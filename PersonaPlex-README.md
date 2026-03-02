# PersonaPlex: Voice and Role Control for Full Duplex Conversational Speech Models

[![Weights](https://img.shields.io/badge/🤗-Weights-yellow)](https://huggingface.co/nvidia/personaplex-7b-v1)
[![Paper](https://img.shields.io/badge/📄-Paper-blue)](https://arxiv.org/abs/2602.06053)
[![Demo](https://img.shields.io/badge/🎮-Demo-green)](https://research.nvidia.com/labs/adlr/personaplex/)
[![Discord](https://img.shields.io/badge/Discord-Join-purple?logo=discord)](https://discord.gg/5jAXrrbwRb)

PersonaPlex is a real-time, full-duplex speech-to-speech conversational model that enables persona control through text-based role prompts and audio-based voice conditioning. Trained on a combination of synthetic and real conversations, it produces natural, low-latency spoken interactions with a consistent persona. PersonaPlex is based on the [Moshi](https://arxiv.org/abs/2410.00037) architecture and weights.

<p align="center">
  <img src="assets/architecture_diagram.png" alt="PersonaPlex Model Architecture">
  <br>
  <em>PersonaPlex Architecture</em>
</p>

## Usage

### Prerequisites

Install the [Opus audio codec](https://github.com/xiph/opus) development library:
```bash
# Ubuntu/Debian
sudo apt install libopus-dev

# Fedora/RHEL
sudo dnf install opus-devel
```

### Installation

Download this repository and install with:
```bash
pip install moshi/.
```

Extra step for Blackwell based GPUs as suggested in (See https://github.com/NVIDIA/personaplex/issues/2):
```bash
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu130
```


### Accept Model License
Log in to your Huggingface account and accept the PersonaPlex model license [here](https://huggingface.co/nvidia/personaplex-7b-v1). <br>
Then set up your Huggingface authentication:
```bash
export HF_TOKEN=<YOUR_HUGGINGFACE_TOKEN>
```

### Launch Server

Launch server for live interaction (temporary SSL certs for https):
```bash
SSL_DIR=$(mktemp -d); python -m moshi.server --ssl "$SSL_DIR"
```

**CPU Offload:** If your GPU has insufficient memory, use the `--cpu-offload` flag to offload model layers to CPU. This requires the `accelerate` package (`pip install accelerate`):
```bash
SSL_DIR=$(mktemp -d); python -m moshi.server --ssl "$SSL_DIR" --cpu-offload
```

Access the Web UI from a browser at `localhost:8998` if running locally, otherwise look for the access link printed by the script:
```
Access the Web UI directly at https://11.54.401.33:8998
```

### RunPod Deployment (Cloud GPU)

PersonaPlex requires 24-40 GB VRAM for real-time inference. [RunPod](https://www.runpod.io/) provides on-demand GPU pods suitable for hosting the model.

#### Prerequisites

- RunPod account with billing configured
- HuggingFace token with access to [nvidia/personaplex-7b-v1](https://huggingface.co/nvidia/personaplex-7b-v1)

#### Create RunPod GPU Pod

1. Go to **RunPod Console > Pods > New Pod**
2. Select GPU: **NVIDIA A100 80GB** (recommended) or A100 40GB / A6000 48GB
3. Under **Container Image**, use a RunPod PyTorch template (e.g. `runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04`)
4. Click **Edit Pod** (or expand **Environment Variables**) and add:
   - `HF_TOKEN`: Your HuggingFace token
5. Under **Expose HTTP Ports**, add **8998** (comma-separated if other ports are listed)
6. (Optional) Attach a network volume mounted at `/root/.cache/huggingface` for model caching across pod restarts
7. Deploy

#### Install and Run PersonaPlex on the Pod

Once the pod is running, open a **Web Terminal** from the RunPod console (or SSH in) and run:

```bash
# Install system dependency
apt-get update && apt-get install -y libopus-dev

# Clone the repo
git clone https://github.com/tsdocode/personaplex.git
cd personaplex

# Download and run the NeuroVision patch script BEFORE installing
curl -O https://raw.githubusercontent.com/gamitha/NeuroVision3D/main/personaplex/apply_neurovision_patch.py
python3 apply_neurovision_patch.py

# Install PersonaPlex (must be after patching)
pip install moshi/.

# Set your HuggingFace token
export HF_TOKEN=<YOUR_HUGGINGFACE_TOKEN>

# Start the server
python -m moshi.server --host 0.0.0.0 --port 8998 --static none
```

> **Important:** The patch script must be run **before** `pip install moshi/.`, since pip installs from the source tree. If you already installed without patching, re-run `pip install moshi/.` after running the script.

> **What the patch changes:**
> - `moshi/moshi/server.py` — Makes `text_prompt` and `voice_prompt` query params optional with sensible defaults, fixes seed query param bug, adds fallback to first available `.pt` voice file

> **Note:** The first startup downloads model weights (~14 GB) and may take a few minutes. Subsequent starts are faster, especially with a network volume attached.

#### Verify Deployment

Once the pod is running, the WebSocket endpoint is available at:

```
wss://<POD_ID>-8998.proxy.runpod.net/api/chat
```

Test connectivity using the included test script (reads `PERSONAPLEX_URL` from your `.env`):

```bash
cd backend
python test_personaplex.py
```

You should see `SUCCESS: Handshake received (0x00). PersonaPlex is ready.` if the pod is running and the model has finished loading.

### NeuroVision3D Integration

PersonaPlex serves as the real-time voice AI backend for [NeuroVision3D](https://github.com/gamitha/NeuroVision3D), a brain tumor analysis platform. The integration enables full-duplex voice conversations about medical imaging results.

#### Architecture

```
+---------------------+     WebSocket (binary)      +-------------------+
|                     |  /api/voice/{sessionId}      |                   |
|   React Frontend    | <--------------------------> |  FastAPI Backend   |
|   (localhost:5173)  |  audio + text + handshake    |  (localhost:8000)  |
|                     |                              |                   |
|  - opus-recorder    |                              |  - Session store   |
|  - AudioWorklet     |                              |  - Medical context |
|  - Waveform viz     |                              |  - WS proxy        |
+---------------------+                              +--------+----------+
                                                              |
                                                     WebSocket (binary)
                                                     /api/chat?text_prompt=...
                                                              |
                                                     +--------v----------+
                                                     |                   |
                                                     |   PersonaPlex     |
                                                     |   (RunPod GPU)    |
                                                     |                   |
                                                     |  - 7B param model |
                                                     |  - Mimi codec     |
                                                     |  - Opus I/O       |
                                                     +-------------------+
```

The NeuroVision backend acts as a WebSocket proxy, injecting medical context from the current analysis session as the `text_prompt` query parameter.

#### How Context Injection Works

When a user starts a voice call in NeuroVision:

1. The FastAPI backend reads the session's analysis results (radiomics, segmentation stats, LLM findings)
2. It constructs a concise medical context string (~100-200 words)
3. This string is URL-encoded and passed as the `text_prompt` query parameter when connecting to PersonaPlex
4. PersonaPlex wraps it in `<system>` tags and uses it to guide the voice conversation

**Example medical text_prompt (patient mode):**
```
You are NeuroVision AI, a compassionate neuroradiology assistant helping a patient
understand their brain MRI results. Key findings: Diagnosis: Glioblastoma. Location:
Right temporal lobe. Tumor volume: 15.3 cm3. Max diameter: 38.2 mm. Available
sequences: FLAIR, T1CE. Speak clearly, avoid jargon, be empathetic and supportive.
```

**Example medical text_prompt (radiologist mode):**
```
You are NeuroVision AI, a neuroradiology copilot assisting a radiologist. Session
abc12345 data: Diagnosis: Glioblastoma. Location: Right temporal lobe. Tumor volume:
15.3 cm3. Enhancing/necrotic ratio: 0.42. Heterogeneity index: 0.78. Available
sequences: FLAIR, T1CE. Provide concise, evidence-based analysis.
```

#### NeuroVision Backend Configuration

Set the following in the NeuroVision backend `.env` file:

```bash
# Point to your RunPod pod (find the Pod ID in RunPod Console > Pods, or in the pod's Connect tab)
PERSONAPLEX_URL=wss://<POD_ID>-8998.proxy.runpod.net

# Voice selection (see Voices section above)
PERSONAPLEX_VOICE_PROMPT=NATF2.pt

# Random seed (-1 to disable)
PERSONAPLEX_SEED=-1
```

#### Audio Protocol

The integration uses the same binary WebSocket protocol as the native PersonaPlex client:

| Byte | Type | Direction | Description |
|------|------|-----------|-------------|
| `0x00` | Handshake | Server -> Client | Signals model is ready |
| `0x01` | Audio | Bidirectional | Opus-compressed audio frames |
| `0x02` | Text | Server -> Client | Incremental text tokens (transcript) |
| `0x03` | Control | Client -> Server | Start/pause/restart actions |
| `0x05` | Error | Server -> Client | Error messages |

Audio is encoded/decoded using Opus at 24 kHz mono via the `opus-recorder` library on the frontend and the `sphn` package on the backend.

### Offline Evaluation

For offline evaluation use the offline script that streams in an input wav file and produces an output wav file from the captured output stream. The output file will be the same duration as the input file.

Add `--cpu-offload` to any command below if your GPU has insufficient memory (requires `accelerate` package). Or install cpu-only PyTorch for offline evaluation on pure CPU.

**Assistant example:**
```bash
HF_TOKEN=<TOKEN> \
python -m moshi.offline \
  --voice-prompt "NATF2.pt" \
  --input-wav "assets/test/input_assistant.wav" \
  --seed 42424242 \
  --output-wav "output.wav" \
  --output-text "output.json"
```

**Service example:**
```bash
HF_TOKEN=<TOKEN> \
python -m moshi.offline \
  --voice-prompt "NATM1.pt" \
  --text-prompt "$(cat assets/test/prompt_service.txt)" \
  --input-wav "assets/test/input_service.wav" \
  --seed 42424242 \
  --output-wav "output.wav" \
  --output-text "output.json"
```

## Voices

PersonaPlex supports a wide range of voices; we pre-package embeddings for voices that sound more natural and conversational (NAT) and others that are more varied (VAR). The fixed set of voices are labeled:
```
Natural(female): NATF0, NATF1, NATF2, NATF3
Natural(male):   NATM0, NATM1, NATM2, NATM3
Variety(female): VARF0, VARF1, VARF2, VARF3, VARF4
Variety(male):   VARM0, VARM1, VARM2, VARM3, VARM4
```

## Prompting Guide

The model is trained on synthetic conversations for a fixed assistant role and varying customer service roles.

### Assistant Role

The assistant role has the prompt:
```
You are a wise and friendly teacher. Answer questions or provide advice in a clear and engaging way.
```

Use this prompt for the QA assistant focused "User Interruption" evaluation category in [FullDuplexBench](https://arxiv.org/abs/2503.04721).

### Customer Service Roles

The customer service roles support a variety of prompts. Here are some examples for prompting style reference:
```
You work for CitySan Services which is a waste management and your name is Ayelen Lucero. Information: Verify customer name Omar Torres. Current schedule: every other week. Upcoming pickup: April 12th. Compost bin service available for $8/month add-on.
```
```
You work for Jerusalem Shakshuka which is a restaurant and your name is Owen Foster. Information: There are two shakshuka options: Classic (poached eggs, $9.50) and Spicy (scrambled eggs with jalapenos, $10.25). Sides include warm pita ($2.50) and Israeli salad ($3). No combo offers. Available for drive-through until 9 PM.
```
```
You work for AeroRentals Pro which is a drone rental company and your name is Tomaz Novak. Information: AeroRentals Pro has the following availability: PhoenixDrone X ($65/4 hours, $110/8 hours), and the premium SpectraDrone 9 ($95/4 hours, $160/8 hours). Deposit required: $150 for standard models, $300 for premium.
```

### Casual Conversations

The model is also trained on real conversations from the [Fisher English Corpus](https://catalog.ldc.upenn.edu/LDC2004T19) with LLM-labeled prompts for open-ended conversations. Here are some example prompts for casual conversations:
```
You enjoy having a good conversation.
```
```
You enjoy having a good conversation. Have a casual discussion about eating at home versus dining out.
```
```
You enjoy having a good conversation. Have an empathetic discussion about the meaning of family amid uncertainty.
```
```
You enjoy having a good conversation. Have a reflective conversation about career changes and feeling of home. You have lived in California for 21 years and consider San Francisco your home. You work as a teacher and have traveled a lot. You dislike meetings.
```
```
You enjoy having a good conversation. Have a casual conversation about favorite foods and cooking experiences. You are David Green, a former baker now living in Boston. You enjoy cooking diverse international dishes and appreciate many ethnic restaurants.
```

Use the prompt `You enjoy having a good conversation.` for the "Pause Handling", "Backchannel" and "Smooth Turn Taking" evaluation categories of FullDuplexBench.

## Generalization

Personaplex finetunes Moshi and benefits from the generalization capabilities of the underlying [Helium](https://kyutai.org/blog/2025-04-30-helium) LLM. Thanks to the broad training corpus of the backbone, we find that the model will respond plausibly to out-of-distribution prompts and lead to unexpected or fun conversations. We encourage experimentation with different prompts to test the model's emergent ability to handle scenarios outside its training distribution. As an inspiration we feature the following astronaut prompt in the WebUI:
```
You enjoy having a good conversation. Have a technical discussion about fixing a reactor core on a spaceship to Mars. You are an astronaut on a Mars mission. Your name is Alex. You are already dealing with a reactor core meltdown on a Mars mission. Several ship systems are failing, and continued instability will lead to catastrophic failure. You explain what is happening and you urgently ask for help thinking through how to stabilize the reactor.
```

## License

The present code is provided under the MIT license. The weights for the models are released under the NVIDIA Open Model license.

## Citation

If you use PersonaPlex in your research, please cite our paper:
```bibtex
@misc{roy2026personaplexvoicerolecontrol,
      title={PersonaPlex: Voice and Role Control for Full Duplex Conversational Speech Models}, 
      author={Rajarshi Roy and Jonathan Raiman and Sang-gil Lee and Teodor-Dumitru Ene and Robert Kirby and Sungwon Kim and Jaehyeon Kim and Bryan Catanzaro},
      year={2026},
      eprint={2602.06053},
      archivePrefix={arXiv},
      primaryClass={cs.CL},
      url={https://arxiv.org/abs/2602.06053}, 
}
```
