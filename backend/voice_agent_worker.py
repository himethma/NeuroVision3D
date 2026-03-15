"""
Entry point for the LiveKit voice agent worker.

Run as:
    python voice_agent_worker.py start

The worker connects to the LiveKit server specified by the LIVEKIT_URL
environment variable and listens for rooms whose names start with
'voice-chat-'.  When a user participant joins such a room, the agent
entrypoint in voice_mode_agent.py is invoked.
"""

from services.voice_mode_agent import entrypoint
from livekit.agents import WorkerOptions, cli

if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
