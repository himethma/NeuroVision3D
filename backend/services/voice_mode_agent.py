"""
LiveKit Voice Agent for in-chat voice mode.

Runs as a separate worker process that listens for LiveKit rooms matching
the 'voice-chat-*' pattern.  When a user joins, it orchestrates a real-time
STT → LLM → TTS pipeline using Deepgram, the same LLM as the text chat,
and Cartesia.  Messages are persisted to the same chat_store used by the
regular text chat so both modes share a continuous conversation history.

Start with:  python voice_agent_worker.py start
"""

import json
import os
import asyncio
from pathlib import Path
from datetime import datetime, timezone

from dotenv import load_dotenv

from livekit.agents import AutoSubscribe, JobContext, WorkerOptions, cli, llm as lk_llm
from livekit.agents.pipeline import VoicePipelineAgent
from livekit.plugins import deepgram, silero, cartesia, openai as lk_openai

from services.chat_agent import (
    append_to_history,
    _load_all_from_disk,
    chat_store,
)
from langchain_core.messages import HumanMessage, AIMessage

load_dotenv()

RESULTS_DIR = Path(__file__).parent.parent / "results"

# Mirror of PROVIDER_BASE_URLS from main.py – kept in sync manually.
PROVIDER_BASE_URLS = {
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1/",
    "google_deepmind": "https://generativelanguage.googleapis.com/v1beta/openai",
    "xai": "https://api.x.ai/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "ollama": "http://localhost:11434/v1",
}


def resolve_llm_config(llm_settings: dict) -> tuple[str, str, str]:
    """Return (base_url, model, api_key) from room-metadata llm_settings."""
    base_url = llm_settings.get("base_url", "https://openrouter.ai/api/v1")
    model = llm_settings.get("model", "nvidia/nemotron-nano-12b-v2-vl:free")
    api_key = llm_settings.get("api_key") or os.getenv("LLM_API_KEY", "")
    return base_url, model, api_key


def build_chat_context(session_id: str, conversation_id: str, system_prompt: str) -> lk_llm.ChatContext:
    """Build a LiveKit ChatContext from existing conversation history."""
    chat_ctx = lk_llm.ChatContext()
    chat_ctx.append(role="system", text=system_prompt)

    conv = chat_store.get(session_id, {}).get(conversation_id)
    if conv:
        for msg in conv["messages"]:
            if isinstance(msg, HumanMessage):
                chat_ctx.append(role="user", text=msg.content)
            elif isinstance(msg, AIMessage):
                chat_ctx.append(role="assistant", text=msg.content)

    return chat_ctx


async def entrypoint(ctx: JobContext):
    """LiveKit agent entrypoint – called when a participant connects."""

    metadata = json.loads(ctx.room.metadata or "{}")
    session_id = metadata.get("session_id")
    conversation_id = metadata.get("conversation_id")
    view_mode = metadata.get("view_mode", "patient")
    llm_settings = metadata.get("llm_settings", {})
    system_prompt = metadata.get("system_prompt", "You are a helpful medical AI assistant.")

    base_url, model, api_key = resolve_llm_config(llm_settings)

    # Load conversation history from disk (the agent worker is a separate
    # process so it won't have anything in memory yet).
    _load_all_from_disk(session_id, RESULTS_DIR)

    chat_ctx = build_chat_context(session_id, conversation_id, system_prompt)

    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    participant = await ctx.wait_for_participant()

    agent = VoicePipelineAgent(
        vad=silero.VAD.load(),
        stt=deepgram.STT(
            model="nova-2-medical",
            language="en",
        ),
        llm=lk_openai.LLM(
            base_url=base_url,
            model=model,
            api_key=api_key,
            temperature=0.4,
        ),
        tts=cartesia.TTS(
            model_id="sonic-2",
        ),
        chat_ctx=chat_ctx,
    )

    # ── Message synchronisation ──────────────────────────────────────────

    @agent.on("user_speech_committed")
    def on_user_speech(msg):
        text = msg.content
        if not text or not text.strip():
            return

        human_msg = HumanMessage(content=text)
        append_to_history(session_id, conversation_id, human_msg, RESULTS_DIR)

        payload = json.dumps({
            "type": "voice_user_message",
            "content": text,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }).encode()
        asyncio.ensure_future(
            ctx.room.local_participant.publish_data(payload, reliable=True)
        )

    @agent.on("agent_speech_committed")
    def on_agent_speech(msg):
        text = msg.content
        if not text or not text.strip():
            return

        ai_msg = AIMessage(content=text)
        append_to_history(session_id, conversation_id, ai_msg, RESULTS_DIR)

        payload = json.dumps({
            "type": "voice_assistant_message",
            "content": text,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }).encode()
        asyncio.ensure_future(
            ctx.room.local_participant.publish_data(payload, reliable=True)
        )

    agent.start(ctx.room, participant)

    greeting = (
        "Hello, I'm your NeuroVision AI assistant. How can I help you today?"
        if view_mode == "patient"
        else "NeuroVision copilot ready. How can I assist?"
    )
    await agent.say(greeting)
