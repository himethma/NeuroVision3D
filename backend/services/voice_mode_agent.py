"""
LiveKit Voice Agent for in-chat voice mode.

Runs as a separate worker process that listens for LiveKit rooms matching
the 'voice-chat-*' pattern.  When a user joins, it orchestrates a real-time
STT -> LLM -> TTS pipeline using Deepgram, the same LLM as the text chat,
and Cartesia.  Messages are persisted to the same chat_store used by the
regular text chat so both modes share a continuous conversation history.

Start with:  python voice_agent_worker.py start

Uses livekit-agents >= 1.4 (Agent + AgentSession API).
"""

import json
import os
import asyncio
import re
from pathlib import Path
from datetime import datetime, timezone

from dotenv import load_dotenv

from livekit.agents import (
    Agent,
    AgentSession,
    AutoSubscribe,
    JobContext,
    WorkerOptions,
    cli,
    llm as lk_llm,
)
from livekit.plugins import deepgram, silero, cartesia, openai as lk_openai

from services.chat_agent import (
    append_to_history,
    _load_all_from_disk,
    chat_store,
)
from langchain_core.messages import HumanMessage, AIMessage

load_dotenv()

RESULTS_DIR = Path(__file__).parent.parent / "results"


_REASONING_BLOCK_PATTERNS = [
    re.compile(r'<unused\d+>\s*thought[\s\S]*?(?=<unused\d+>|$)', re.IGNORECASE),
    re.compile(r'<think>[\s\S]*?</think>', re.IGNORECASE),
    re.compile(r'<thinking>[\s\S]*?</thinking>', re.IGNORECASE),
    re.compile(r'<analysis>[\s\S]*?</analysis>', re.IGNORECASE),
]

_REASONING_TOKEN_PATTERN = re.compile(
    r'<unused\d+>|<\|(?:analysis|reasoning|thought|assistant|user|system)\|>',
    re.IGNORECASE,
)

_HALLUCINATED_IMAGE_PATTERNS = [
    re.compile(r'!\[[^\]]*\]\(data:image/[^)]+\)', re.DOTALL),
    re.compile(r'<img[^>]*src=["\']data:image/[^"\']+["\'][^>]*/?\\s*>', re.IGNORECASE | re.DOTALL),
    re.compile(r'data:image/[a-zA-Z+]+;base64,[A-Za-z0-9+/=\s]{50,}'),
]


def sanitize_voice_assistant_output(text: str) -> str:
    """Strip hidden reasoning and markdown-like artifacts from voice replies."""
    if not text:
        return ""

    cleaned = text

    for pattern in _REASONING_BLOCK_PATTERNS:
        cleaned = pattern.sub("", cleaned)
    cleaned = _REASONING_TOKEN_PATTERN.sub("", cleaned)

    for pattern in _HALLUCINATED_IMAGE_PATTERNS:
        cleaned = pattern.sub("", cleaned)

    # Convert common markdown to plain spoken text.
    cleaned = re.sub(r'^\s*#{1,6}\s*', '', cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r'^\s*[-*+]\s+', '', cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r'^\s*\d+\.\s+', '', cleaned, flags=re.MULTILINE)
    cleaned = re.sub(r'\*\*(.*?)\*\*', r'\1', cleaned)
    cleaned = re.sub(r'__(.*?)__', r'\1', cleaned)
    cleaned = re.sub(r'`([^`]*)`', r'\1', cleaned)
    cleaned = re.sub(r'\[(.*?)\]\((.*?)\)', r'\1', cleaned)

    cleaned = re.sub(r'\n{2,}', '\n', cleaned)
    cleaned = re.sub(r'[ \t]{2,}', ' ', cleaned)
    return cleaned.strip()


def resolve_llm_config(llm_settings: dict) -> tuple[str, str, str]:
    """Return (base_url, model, api_key) from room-metadata llm_settings."""
    base_url = llm_settings.get("base_url", "https://openrouter.ai/api/v1")
    model = llm_settings.get("model", "nvidia/nemotron-nano-12b-v2-vl:free")
    api_key = llm_settings.get("api_key") or os.getenv("LLM_API_KEY", "")
    return base_url, model, api_key


def build_chat_context(session_id: str, conversation_id: str, system_prompt: str) -> lk_llm.ChatContext:
    """Build a LiveKit ChatContext from existing conversation history."""
    chat_ctx = lk_llm.ChatContext()

    conv = chat_store.get(session_id, {}).get(conversation_id)
    if conv:
        for msg in conv["messages"]:
            if isinstance(msg, HumanMessage):
                chat_ctx.add_message(role="user", content=msg.content)
            elif isinstance(msg, AIMessage):
                chat_ctx.add_message(role="assistant", content=msg.content)

    return chat_ctx


async def entrypoint(ctx: JobContext):
    """LiveKit agent entrypoint -- called when a participant connects."""

    # Must connect first — room metadata is only available after joining.
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    metadata = json.loads(ctx.room.metadata or "{}")
    session_id = metadata.get("session_id")
    conversation_id = metadata.get("conversation_id")
    view_mode = metadata.get("view_mode", "patient")
    llm_settings = metadata.get("llm_settings", {})
    system_prompt = metadata.get("system_prompt", "You are a helpful medical AI assistant.")

    base_url, model, api_key = resolve_llm_config(llm_settings)

    # Load conversation history from disk (the agent worker is a separate
    # process so it won't have anything in memory yet).
    if session_id:
        _load_all_from_disk(session_id, RESULTS_DIR)

    chat_ctx = build_chat_context(session_id, conversation_id, system_prompt)

    # Wrap the medical system prompt with voice-specific instructions so the
    # LLM responds in natural conversational speech, not written text.
    voice_instructions = (
        "You are in a live voice conversation. Your responses will be spoken "
        "aloud via text-to-speech, NOT displayed as text. You MUST follow "
        "these rules strictly:\n"
        "- Respond in natural, conversational spoken language.\n"
        "- NEVER use markdown, headers, bullet points, numbered lists, bold, "
        "italics, or any formatting.\n"
        "- NEVER use symbols like #, *, -, or colons to structure your output.\n"
        "- Weave information naturally into flowing sentences and paragraphs, "
        "the way a doctor would explain things verbally in person.\n"
        "- Keep responses concise. Aim for 2-4 short sentences per turn unless "
        "the user asks for a detailed explanation.\n"
        "- Use simple transitions like 'also', 'and', 'on top of that', "
        "'another thing to mention' instead of lists.\n"
        "- Spell out abbreviations and numbers naturally (say 'about 59 cubic "
        "centimeters' not '58.7 cm³').\n"
        "- If the user asks a broad question, give a brief high-level answer "
        "first, then offer to go deeper on specific parts.\n\n"
        "Here is your medical context and role:\n"
    )
    full_instructions = voice_instructions + system_prompt

    agent = Agent(
        instructions=full_instructions,
        chat_ctx=chat_ctx,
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
            model="sonic-2",
        ),
    )

    session = AgentSession()

    # ── Message synchronisation ──────────────────────────────────────────

    @session.on("user_input_transcribed")
    def on_user_input(event):
        """Fires when the user's speech is transcribed (interim + final)."""
        if not event.is_final:
            return
        text = event.transcript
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

    @session.on("conversation_item_added")
    def on_conversation_item(event):
        """Fires when a new message (user or assistant) is added to the conversation."""
        item = event.item
        # Only persist assistant messages here (user messages handled above).
        # We no longer publish assistant text via data channel — the LiveKit
        # agents framework publishes transcription segments automatically,
        # which the frontend uses for real-time streaming display.
        if item.role != "assistant":
            return
        text = sanitize_voice_assistant_output(item.text_content)
        if not text or not text.strip():
            return

        ai_msg = AIMessage(content=text)
        append_to_history(session_id, conversation_id, ai_msg, RESULTS_DIR)

    await session.start(
        agent=agent,
        room=ctx.room,
    )

    greeting_instruction = (
        "Greet the user warmly as their NeuroVision AI assistant and ask how you can help."
        if view_mode == "patient"
        else "Greet the user briefly as the NeuroVision copilot and ask how you can assist."
    )
    await session.generate_reply(instructions=greeting_instruction)
