# NeuroVision: A Study Guide

NeuroVision is a full-stack medical imaging application that takes raw brain MRI scans, segments tumors using deep learning, extracts quantitative features, and then leverages large language models to produce clinical assessments — all rendered through an interactive 3D browser interface with optional voice interaction. If you understand every layer of this system, you will have touched nearly every major discipline in modern applied AI: computer vision, 3D graphics, natural language processing, real-time audio, and full-stack web engineering.

This guide walks you through the codebase concept by concept, starting from the raw data and working outward to the user experience. By the end, you should be able to open any file in the repository and understand not just *what* it does, but *why* it exists and how it connects to everything else.

---

## The Language of Brain Scans

Before a single line of code runs, there is a patient in a scanner. Understanding the data formats and imaging physics that produce the input to NeuroVision is essential — everything downstream depends on it.

### MRI Modalities: Why Multiple Scans of the Same Brain?

An MRI machine doesn't take a photograph. It measures how hydrogen atoms in your tissue respond to magnetic pulses, and by varying the pulse *sequence*, you can make different tissue types light up or fade away. This is why a single patient typically gets several scans of the same brain:

- **FLAIR** (Fluid-Attenuated Inversion Recovery) suppresses the signal from cerebrospinal fluid, making abnormal tissue near ventricles — like edema — dramatically visible.
- **T1ce** (T1 contrast-enhanced) uses an injected contrast agent (gadolinium) that accumulates in regions with a disrupted blood-brain barrier. Active, vascularized tumor tissue *lights up*.
- **T1** (without contrast) gives strong gray-white matter differentiation — good for anatomy.
- **T2** highlights fluid-rich regions, complementing FLAIR.

NeuroVision requires FLAIR and T1ce — these two modalities carry the most diagnostic signal for tumor segmentation. T1 and T2 are accepted but optional, used to enrich analysis when available. However, the upload requirements differ by format: the NIfTI upload flow requires only FLAIR and T1ce, with T1 and T2 optional. The DICOM upload flow additionally requires T2 as a mandatory modality, because DICOM scans may need NeSVoR reconstruction of the T2 volume — a process that cannot proceed without T2 data.

### DICOM and NIfTI: Two Ways to Store a 3D Brain

Hospital scanners produce **DICOM** files — one file per 2D slice, stuffed with metadata (patient name, scan parameters, machine model, and hundreds of other tags). DICOM is the *lingua franca* of clinical imaging, but it's unwieldy for computation: a single brain scan might be 200 separate files.

**NIfTI** is the research world's answer. It packs an entire 3D volume into a single file, with a compact header containing the *affine matrix* — a 4×4 transformation that maps every voxel index (i, j, k) to a real-world coordinate in millimeters. This is what makes it possible to say "this tumor is 3.2 cm from midline" rather than "it's at voxel (64, 78, 42)."

NeuroVision accepts both formats. When DICOM arrives, it's converted to NIfTI using `dcm2niix` — a battle-tested command-line tool — before any processing begins. The conversion pipeline also detects missing slices through two mechanisms: first, `dcm2niix`'s combined stdout/stderr output is parsed using regex pattern matching against phrases like "missing slice," "slice gap," "irregular slice spacing," and "non-uniform slice" (eight patterns in total); second, when `dcm2niix` fails and the pydicom fallback is used, the converter checks whether the resulting slice count falls below a minimum threshold of 80 slices. Incomplete acquisitions are surprisingly common and cause catastrophic artifacts in 3D analysis.

### Voxels, Affine Matrices, and Why Coordinates Matter

A voxel is the 3D equivalent of a pixel. But unlike pixels on a screen, voxels have *physical size* — a voxel might represent a 1mm × 1mm × 3mm cube of brain tissue. The affine matrix in a NIfTI header encodes this relationship: it tells you the physical dimensions, orientation, and position of the volume in patient space. Every quantitative measurement in NeuroVision — tumor volume in cubic millimeters, surface area, maximum diameter — relies on this matrix being correct. When you see code reaching into `nib.load(path).affine`, that's what it's doing: grounding abstract arrays in physical reality.

---

## Seeing Through the Data: Deep Learning Models

NeuroVision uses three distinct neural networks, each solving a fundamentally different problem. Understanding *why* each architecture was chosen is more important than memorizing layer counts.

### The 3D U-Net: Finding Tumors Voxel by Voxel

The core clinical task is **semantic segmentation** — classifying every single voxel in a brain volume as one of four classes:

| Class | Meaning | Clinical Significance |
|-------|---------|----------------------|
| 0 | Background | Healthy tissue |
| 1 | Necrotic/Core | Dead tumor center — indicates aggressive behavior |
| 2 | Edema | Swelling around tumor — affects surgical planning |
| 3 | Enhancing | Active, growing tumor — primary treatment target |

The architecture chosen for this is a **3D U-Net**, which is essentially two mirrored halves joined by skip connections. The *encoder* half progressively downsamples the volume, building up abstract feature representations ("this region has an intensity pattern consistent with enhancing tumor"). The *decoder* half upsamples back to full resolution, but here's the key insight: at each level, it receives a *skip connection* from the corresponding encoder level, which provides the fine-grained spatial detail that downsampling destroyed. This combination of "what" (from the deep layers) and "where" (from the skip connections) is what makes U-Nets so effective for segmentation.

The model takes 128×128×128 patches with 2 channels (FLAIR + T1ce) and outputs a 4-class probability map. Training uses **categorical cross-entropy** as the loss function, with the **Dice coefficient** as the primary evaluation metric — a measure specifically designed for segmentation that handles the severe class imbalance inherent in medical images (most of the brain is healthy tissue). Per-class Dice scores (necrotic, edema, enhancing) are tracked alongside precision, sensitivity, and specificity.

The following animation illustrates how the U-Net's encoder-decoder architecture processes a 3D brain volume:

<!-- VIDEO_PROMPT
Create a Manim animation showing the 3D U-Net architecture processing a brain MRI volume. Begin by showing a small 3D cube labeled "128×128×128 Input (FLAIR + T1ce)" on the left side. Then animate the encoder path: show the cube shrinking in spatial dimensions through 4 stages (each halving resolution) while growing in depth/channel count, represented by the cube becoming flatter but deeper. Label each stage with its resolution. At the bottleneck (the smallest, deepest representation), pause and label it "Abstract Features — 'what is here?'"

Then animate the decoder path on the right: show the cube growing back to original spatial dimensions while shrinking in channel count. At each decoder stage, draw a horizontal arrow from the corresponding encoder stage to the decoder stage, labeled "Skip Connection." Animate data flowing along these arrows and merging with the upsampled features. Label the skip connections with "Fine spatial detail — 'where exactly?'"

Finally, show the output as a 128×128×128 volume with 4 colored layers, each labeled: Background (gray), Necrotic (dark red), Edema (yellow), Enhancing (bright green). End with a single axial slice view showing the brain with colored tumor regions overlaid, and a caption: "Every voxel classified into one of 4 tumor classes."

Use a dark background. Keep the animation smooth and educational, with each step appearing sequentially so the viewer can follow the data flow from input through encoding, bottleneck, decoding with skip connections, to final segmentation output.
-->

### NeSVoR: Hallucinating Missing Brain Slices (Optional, T2-Only)

Sometimes the DICOM scan arrives with gaps — missing slices caused by patient movement, acquisition artifacts, or protocol decisions. You can't just interpolate linearly between slices (that creates visible banding artifacts), and you can't run the 3D U-Net on incomplete data (it expects a dense volume). Critically, NeSVoR reconstruction is **optional** — it applies only to T2-weighted volumes that the slice validator flags as incomplete. If the scan passes validation, or if the user manually chooses to skip reconstruction (a path explicitly available in the `ReconstructionPanel` UI), processing proceeds directly to segmentation without NeSVoR.

NeSVoR (**Ne**ural **S**uper-**Vo**lumes for **R**econstruction) solves this with **Implicit Neural Representations** — a technique where a small neural network *learns to be the volume*. Instead of storing voxel values in an array, you train a network that takes a 3D coordinate (x, y, z) as input and outputs the intensity value at that point. The beauty of this approach is that the network, once trained on the available slices, can be queried at *any* coordinate — including positions where slices are missing. It "fills in the gaps" by learning the smooth, continuous structure of brain tissue.

The implementation uses hash-grid encoding across 16 hierarchical levels (a technique borrowed from NeRF, the neural radiance field literature) and Total Variation regularization to prevent the reconstructed volume from becoming noisy. It trains for 2,000 steps with an Adam optimizer — long enough to converge, short enough to complete in a few minutes.

<!-- VIDEO_PROMPT
Create a Manim animation explaining NeSVoR's Implicit Neural Representation approach to 3D reconstruction. 

Start by showing a vertical stack of 2D brain scan slices arranged in 3D space along a z-axis. Then remove every 3rd or 4th slice, leaving visible gaps. Label this "Incomplete Scan — Missing Slices." Highlight the gaps with red dashed rectangles.

Next, show a failed attempt: animate linear interpolation between existing slices in a gap, producing a blurry, banded result. Label it "Naïve Interpolation — Artifacts" with a red X.

Then introduce the NeSVoR approach. Show a small neural network diagram (a few connected layers) at the center. Draw an arrow from a 3D coordinate label "(x, y, z)" entering the network, and an arrow exiting labeled "intensity value." Animate several coordinate points being fed through the network, each producing a correct intensity value. Label this "Implicit Neural Representation: the network IS the volume."

Show the training process: animate the existing slices sending their known voxel values as training data to the network (arrows from slices to network), with a loss value decreasing over iterations (show a small loss curve dropping from high to low over "2000 steps").

Finally, show the trained network being queried at coordinates in the gap regions. Animate new slices appearing in the previously empty gaps, with smooth, realistic tissue patterns. The final frame should show the complete, dense volume stack with all gaps filled. Label: "Complete 3D Volume Reconstructed."

Use a dark background with the existing slices in blue/white and the reconstructed slices highlighted with a subtle green glow to distinguish them.
-->

### MedASR: When Radiologists Talk Instead of Type

The third model is entirely different in character. **MedASR** is a speech recognition system based on Google's Medical ASR Conformer (105 million parameters), fine-tuned for medical terminology. Radiologists often dictate findings rather than type them, and general-purpose speech recognition stumbles on words like "glioblastoma" or "periventricular." MedASR bridges this gap.

It expects 16 kHz mono audio (auto-resampled from other rates), runs through the Hugging Face Transformers pipeline, and outputs plain text. On Apple Silicon, it uses Metal Performance Shaders (MPS) for acceleration; on NVIDIA hardware, CUDA; otherwise, CPU. This fallback chain — `MPS → CUDA → CPU` — is a pattern you'll see throughout the codebase, reflecting the reality that medical AI tools must run on whatever hardware is available.

---

## Quantifying What the Eye Sees: Radiomics

A segmentation mask tells you *where* the tumor is. Radiomics tells you *what kind* of tumor it might be, by extracting hundreds of quantitative features that characterize its shape, intensity, and texture. Think of it as translating a visual impression ("this tumor looks irregular and heterogeneous") into numbers that can be compared across patients and fed into downstream analysis.

### The Three Families of Features

**Morphological features** describe geometry in the most literal sense: how big is this tumor, and what shape is it? The implementation computes six specific measurements: volume in mm³, surface area in mm² (via marching cubes), maximum diameter (via convex hull vertex distances), sphericity (how close the shape is to a perfect sphere), compactness, and irregularity (defined as 1 − sphericity). A compact, spherical tumor has high sphericity and low irregularity, while an infiltrative, tentacle-like one shows the opposite pattern. All of these are computed using voxel counts scaled by the physical spacing extracted from the NIfTI affine matrix — without that grounding in millimeters, the numbers would be meaningless.

**Intensity features** describe the distribution of brightness values within a tumor region. The implementation computes seven statistics: min, max, mean, median, standard deviation, skewness, and kurtosis. The basics — mean, median, standard deviation, min, max — tell you the central tendency and spread. But the higher-order statistics are where the clinical nuance lives. *Skewness* tells you whether the distribution is lopsided (most values clustered at one end), and *kurtosis* tells you whether it has heavy tails (extreme values). Separately, histogram-derived metrics — Shannon *entropy* and *energy* — are computed from a 64-bin intensity histogram. Entropy measures how unpredictable the intensity values are: a homogeneous tumor has low entropy, while a heterogeneous tumor — with a chaotic mix of necrotic, cystic, and solid tissue — has high entropy, often a marker of aggressive behavior. Energy captures the concentration of the distribution.

**Texture features** are the most sophisticated, and understanding them requires a shift in thinking. Intensity features treat each voxel independently — they ask "what values are present?" Texture features ask a fundamentally different question: "how are those values *arranged* in space?" Two tumor regions could have identical mean intensity and identical entropy, yet look completely different under a microscope because the intensities are organized in different spatial patterns. NeuroVision implements four families of texture descriptors to capture this:

- **GLCM** (Gray Level Co-occurrence Matrix) asks: for each pair of intensity values, how often do they appear *adjacent* to each other? A smooth, homogeneous tissue produces very regular co-occurrence patterns — high values on the diagonal. A speckled, irregular tissue produces scattered co-occurrences across the matrix. From this matrix, summary statistics like contrast, homogeneity, and correlation are computed.
- **GLRLM** (Gray Level Run Length Matrix) captures *streakiness* — how many consecutive voxels share the same intensity in a given direction. A tissue with long, uniform runs looks very different from one with short, fragmented runs, even if their overall intensity distributions are identical.
- **GLSZM** (Gray Level Size Zone Matrix) characterizes the size of connected regions sharing similar intensity. Large homogeneous zones suggest well-organized tissue; small, fragmented zones suggest disorganization.
- **NGTDM** (Neighborhood Gray Tone Difference Matrix) quantifies *local contrast* — how much each voxel deviates from its neighbors. High NGTDM values mean sharp local boundaries; low values mean gradual transitions.

All of these texture computations are performed via **PyRadiomics** (backed by SimpleITK) on a **single 2D axial slice** near the tumor centroid — the extractor is configured with `force2D=True` and `resampledPixelSpacing` set to `None` (disabling resampling), and processes an axial slice extracted at the center-of-mass z-coordinate of the tumor mask. The 2D SimpleITK images are created from raw NumPy slices without explicit spacing assignment, so PyRadiomics operates on the default pixel grid rather than physically calibrated coordinates. This is a deliberate engineering choice: computing full 3D texture matrices over the entire volume would be prohibitively slow for an interactive application, and a representative 2D slice captures the dominant textural patterns efficiently. The analysis is fundamentally 2D, not volumetric.

Beyond these three families, NeuroVision computes a specific set of **derived clinical indices**: a **heterogeneity coefficient of variation** (standard deviation divided by mean intensity within the tumor), a **T1ce enhancement index** (mean T1ce intensity inside the tumor divided by mean intensity outside), a **T1ce-to-FLAIR intensity ratio**, and a **signal mismatch flag** that fires when the T1ce/FLAIR ratio exceeds 1.5 or falls below 0.67 — a potential indicator of discordant enhancement patterns. These are narrower and more targeted than a generic "growth indicators" description might suggest.

The following animation shows how radiomics transforms a segmentation mask into quantitative features:

<!-- VIDEO_PROMPT
Create a Manim animation showing the radiomics feature extraction pipeline. 

Start with a 2D brain slice showing a segmented tumor with three colored regions: necrotic core (dark red), edema (yellow), and enhancing tumor (green). Label each region.

Phase 1 — Morphology: Zoom into the enhancing region. Show its outline being traced, then animate measurements appearing: an arrow across the widest part labeled "Max Diameter: 42mm," a fill animation labeled "Volume: 12,340 mm³," and the perimeter highlighted labeled "Surface Area: 2,890 mm²." Show a sphere overlay fading in and out to illustrate sphericity comparison.

Phase 2 — Intensity: Show a histogram building up from the voxel values inside the enhancing region. Label the x-axis "Voxel Intensity" and y-axis "Frequency." Animate markers appearing on the histogram: mean (vertical line), standard deviation (shaded region), and label the shape characteristics "Skewness: 0.3, Kurtosis: 2.1, Entropy: 4.7."

Phase 3 — Texture: Show a small 5×5 grid of voxel intensities zoomed in from the tumor. Animate the construction of a GLCM matrix: highlight pairs of adjacent voxels, show arrows connecting them, and build a co-occurrence matrix table step by step. Then show the GLCM being summarized into single numbers: "Contrast: 0.8, Homogeneity: 0.6, Correlation: 0.4." Briefly show similar matrices (GLRLM, GLSZM) appearing as smaller thumbnails.

Phase 4 — Output: Show all the computed numbers flowing into a structured JSON document. The final frame displays the JSON with sections for morphology, intensity, and texture, with a label: "Hundreds of features quantifying tumor characteristics."

Use a dark background with clean, medical-themed colors.
-->

### The Radiomics Pipeline in Code

The service at `backend/services/radiomics_analyzer.py` orchestrates this entire extraction. It loads the segmentation mask and creates a **whole-tumor binary mask** (`mask_data > 0`) — collapsing all three tumor classes into a single region rather than analyzing each class separately. It then computes all feature families across this unified mask for each available MRI modality, generates diagnostic plots (rendered as base64-encoded PNGs for embedding in web responses), and persists everything as a structured JSON file tagged with `schema_version: "backend_radiomics_v1"`. This JSON — saved as `analysis_result.json` — becomes the versioned contract between the radiomics engine, the LLM analysis layer, and the frontend UI. The frontend checks for this exact schema version before rendering results, ensuring backward compatibility as the analysis pipeline evolves.

The Python libraries doing the heavy lifting are **SimpleITK** (spatial filtering, registration), **scikit-image** (morphological operations, mesh generation for surface area), **SciPy** (convex hulls, distance metrics), and **nibabel** (NIfTI I/O). Each of these is a deep ecosystem in its own right, but in NeuroVision they're orchestrated together behind a clean service interface.

---

## Making AI Speak Medicine: LLM Integration

The radiomics features and MRI slices are quantitatively rich but clinically opaque — a number like "GLCM contrast: 0.83" means nothing to a patient and requires context even for a radiologist. This is where Large Language Models enter the picture: they synthesize the visual and quantitative evidence into structured clinical assessments.

### The Multi-Provider Architecture

NeuroVision doesn't lock you into a single LLM provider. It supports **OpenAI** (GPT-4o), **Anthropic** (Claude), **Google** (Gemini), **xAI** (Grok), **OpenRouter** (aggregator), and **Ollama** (local models). This is architecturally significant: it means the LLM integration layer must handle differences in API formats, authentication, and response structures.

However, the abstraction is *not* a unified LangChain provider layer, as you might expect. The system uses two distinct approaches depending on the task. For **vision analysis** (sending MRI slices to a multimodal LLM), the `llm_analyzer.py` service makes **direct HTTP calls** via `httpx` to OpenAI-compatible APIs — constructing the multimodal message payloads manually and parsing the JSON responses by hand. For **chat**, the system uses **LangChain's `ChatOpenAI`** class, which routes through any OpenAI-compatible endpoint (since most providers now expose one). Configuration flows through `backend/config/llm_config.yaml` for defaults and per-request overrides via the frontend settings (persisted in `localStorage` under `neurovision.llm_settings.v1`). The default fallback is Google's MedGemma — a medically fine-tuned model.

### Vision Analysis: When the LLM Looks at the Scan

The most striking LLM feature is **Vision Analysis**. The backend selects representative MRI slices, encodes them as base64 images, and sends them alongside the radiomics JSON context to a vision-capable LLM. The model receives both *visual* evidence (the actual appearance of the tumor) and *quantitative* evidence (the computed features), and synthesizes them into a structured clinical assessment: tumor classification, anatomical location, prognostic markers, and risk scoring.

The output is structured JSON — not free-form text — enabling the frontend to render it as a formatted report with consistent sections. Error recovery includes JSON parsing repair and model-specific formatting fixes, because LLMs occasionally produce malformed output.

### LangGraph: The Reasoning Engine Behind Chat

The chat interface isn't a simple request-response loop. It's built on **LangGraph**, which implements a **ReAct** (Reasoning + Action) agent pattern — but the tools available and the data flow are more specific than a generic "query anything" pattern.

The agent's radiomics data and LLM analysis results are **preloaded into the system prompt** at the start of each conversation. The `build_chat_system_prompt` function pulls the analysis result from the session, strips large binary data (base64 images, histograms) to save tokens, and embeds the remaining JSON directly into the prompt. This means the agent already *knows* the tumor volume, intensity statistics, and clinical assessment — it doesn't fetch them via tool calls.

The tools the agent *does* have are **visualization tools**: `render_segmented_mri_slice` (which renders a color-filled tumor overlay on a brain slice) and `annotate_mri_slice` (which draws contour outlines with text labels and optional region highlighting). When a user asks "show me the tumor on an axial slice," the agent invokes one of these tools, which generates a PNG image and streams it back to the frontend. For models that support native tool calling, LangGraph's `create_react_agent` handles this automatically. For models that don't (many open-source LLMs), the agent falls back to a **text-based ReAct loop** — the system prompt includes explicit instructions for outputting `Action: tool_name` / `Action Input: {json_args}` blocks, which the backend parses with regex and executes manually.

<!-- VIDEO_PROMPT
Create a Manim animation showing how the LangGraph chat agent handles a user question with tool calling.

Scene 1 — System Prompt Construction: Show a "build_chat_system_prompt" function pulling data from two sources: "analysis_result.json" (radiomics) and "llm_analysis" (clinical assessment). Animate these being stripped of large binary data (base64 images crossed out) and injected into a large "System Prompt" document. Label: "All analysis data preloaded into context — no tool calls needed for data retrieval."

Scene 2 — Setup: Show a chat interface on the left with a user message: "Can you show me the tumor on an axial slice?" Show the LangGraph agent as a circular node in the center, connected to two tool nodes on the right: "render_segmented_mri_slice" and "annotate_mri_slice."

Scene 3 — Reasoning: Animate the user message flowing into the agent node. Show a thought bubble appearing: "The user wants to SEE the tumor → I should call render_segmented_mri_slice." Label this step "REASON."

Scene 4 — Action (Two Paths): Fork into two parallel paths. Path A (labeled "Native Tool Calling"): Show the agent emitting a structured tool_call JSON that LangGraph intercepts and executes. Path B (labeled "Text ReAct Fallback"): Show the agent outputting raw text "Action: render_segmented_mri_slice / Action Input: {plane: axial}" which a regex parser intercepts. Both paths converge at the tool execution. Label: "Fallback for models without native tool support."

Scene 5 — Tool Execution: Show the tool loading MRI + mask volumes, extracting a 2D slice, rendering a color-coded tumor overlay (red/green/yellow regions), and encoding it as a base64 PNG. Animate the image flowing back as an SSE "tool_result" event.

Scene 6 — Response: Show the agent producing a text response that flows back alongside the image to the chat interface: "Here's the axial view through the tumor center. The red region shows the necrotic core, green is edema..." Show both text and image appearing in the chat.

Scene 7 — State Persistence: Show a small "chats/{conv_id}.json" file icon below the agent, with arrows showing the entire exchange being saved to disk. Label: "Multi-turn conversation state persisted per conversation."

Use a dark background with the agent node in blue, tool nodes in green, and arrows showing clear directional data flow.
-->

### Streaming and Server-Sent Events

LLM responses can take several seconds to generate. Rather than making the user stare at a spinner, NeuroVision streams responses using **Server-Sent Events (SSE)**. SSE is a one-way protocol (server → client) built on standard HTTP — simpler than WebSockets for this use case because chat responses only flow in one direction. The backend emits SSE events of several types: `token` (text content), `tool_call` (name and arguments), `tool_result` (including rendered image data), `done` (final assembled response with conversation ID), and `error`. The streaming behavior varies by mode: in **native tool-calling mode**, text chunks from the LLM are accumulated internally and emitted as a single `token` event at the end (after sanitization), rather than streamed incrementally; in **text-based ReAct mode**, content is also accumulated per iteration before being emitted as a chunk. The frontend's `useCopilotChat` hook consumes this stream and renders content as it arrives. The hook also applies its own **hallucination guard** — stripping any inline base64 image data that the LLM may have fabricated in its text output.

---

## Giving AI a Voice: Real-Time Audio

The voice system is architecturally the most complex feature in NeuroVision, because it requires real-time bidirectional communication, audio codec processing, and coordination between browser APIs and backend services.

### The WebSocket Pipeline

Unlike REST APIs (request-response) and SSE (one-way streaming), voice communication is inherently **bidirectional**: the user speaks while the system may be responding. This requires **WebSockets** — persistent, full-duplex connections where both sides can send data at any time.

The connection lifecycle at `WebSocket /api/voice/{session_id}` works like this: the client opens a connection and waits. The **server initiates the handshake** by sending a `0x00` handshake message — the client does *not* send the first message. Only after receiving this server handshake does the client transition to "active" status and begin capturing microphone audio. Then a continuous loop begins — the client sends Opus-encoded audio chunks while the server sends back transcriptions (as text messages) and, optionally, synthesized speech (as audio messages).

### The Binary Message Protocol

Audio data is inherently binary, and wrapping it in JSON would be wasteful. NeuroVision defines a custom **binary message protocol** (in `frontend/src/lib/voiceProtocol.js`) where each message starts with a single byte identifying its type:

| Byte | Type | Purpose |
|------|------|---------|
| `0x00` | Handshake | Initial connection setup (server-initiated) |
| `0x01` | Audio | Opus-compressed audio data |
| `0x02` | Text | UTF-8 incremental text tokens |
| `0x03` | Control | Action byte (e.g., stop stream) |
| `0x04` | Metadata | JSON metadata payload |
| `0x05` | Error | UTF-8 error message |
| `0x06` | Ping | Keep-alive heartbeat |

This is a clean, efficient protocol design. The 1-byte header means virtually zero overhead per message — important when you're sending dozens of audio chunks per second.

### The Opus Codec and Web Workers

Raw PCM audio is enormous — 16-bit stereo at 44.1 kHz generates roughly 170 KB per second, and even 16-bit mono at 16 kHz is about 32 KB/s. Over a sustained voice conversation, that adds up fast, especially on constrained connections. **Opus** is a modern lossy audio codec purpose-built for real-time communication: it achieves high voice quality at bitrates 10–20 times lower than uncompressed audio. On the browser side, the **opus-recorder** library captures microphone input and compresses it into Opus frames before any data crosses the WebSocket.

But compression is only half the problem. Decompressing incoming Opus audio on the main JavaScript thread — the same thread responsible for rendering the UI, handling user interactions, and running React — would cause the interface to stutter. Every time a burst of audio packets arrived, the UI would freeze while the decoder processed them. NeuroVision solves this by offloading Opus decoding to a **Web Worker** (`decoderWorkerSetup.js`) — a background JavaScript thread that runs completely independently of the main UI thread. The worker receives raw Opus packets from the WebSocket, decompresses them into PCM sample buffers, and passes the audio data back to the main thread via an **AudioWorklet** for playback. The AudioWorklet itself operates in the browser's audio rendering thread — a high-priority, low-latency context specifically designed for real-time audio processing. The result is smooth, glitch-free audio playback even while the rest of the UI remains fully responsive to user interactions.

### Personaplex: Optional Voice Synthesis

If the optional **Personaplex** service is deployed — an NVIDIA voice AI system designed for high-quality medical speech — the backend proxies the WebSocket traffic to Personaplex, which handles text-to-speech synthesis and returns audio. Personaplex can be configured with a specific voice profile (`PERSONAPLEX_VOICE_PROMPT`) and a reproducibility seed, making the synthesized voice consistent across sessions. Without Personaplex, the voice call will **fail to connect** — the backend WebSocket handler proxies directly to Personaplex, so if the service is unreachable, the connection errors out rather than degrading gracefully to text-only mode. **MedASR** is available as a **separate transcription endpoint** (`/api/transcribe`), independent of the voice call system — it accepts audio file uploads and returns text, but it does not participate in the real-time WebSocket voice pipeline. This means voice features require Personaplex to be deployed, while transcription-only workflows can use MedASR independently.

Beyond the WebSocket voice-call mode, the full-screen text chat interface (`FullScreenChat.jsx`) includes a **local microphone dictation** feature. When the user taps the microphone button, the browser captures audio via `getUserMedia`, accumulates PCM samples in a `ScriptProcessorNode`, and periodically sends them to the `/api/transcribe` MedASR endpoint for incremental transcription. The returned text is injected into the chat input field, allowing hands-free message composition without requiring the full Personaplex voice-call pipeline. This dictation flow is entirely separate from the WebSocket voice system — it uses standard HTTP POST requests and runs on the UI thread's audio context.

<!-- VIDEO_PROMPT
Create a Manim animation showing the complete voice chat data flow in NeuroVision.

Left side — Browser: Show three stacked layers: "UI Thread" (top, blue), "AudioWorklet" (middle, green), "Web Worker" (bottom, orange).

Right side — Server: Show two stacked layers: "FastAPI WebSocket Handler" (top, purple), "MedASR / Personaplex" (bottom, red).

Center: Show a WebSocket connection as a persistent bidirectional pipe between browser and server.

Outbound flow (user speaking): 
1. Animate a microphone icon in the UI layer capturing audio
2. Show raw PCM audio flowing down to the AudioWorklet
3. AudioWorklet encodes to Opus format (show compression: large waveform → small packet)  
4. Show the Opus packet getting a 0x01 type header prepended
5. Packet travels through the WebSocket pipe to the server
6. Server decodes Opus back to PCM
7. PCM flows to MedASR, which outputs text: "The tumor appears to be..."

Inbound flow (AI responding):
1. Server generates response text
2. Text flows to Personaplex, which synthesizes speech audio
3. Audio gets Opus-encoded with 0x01 header
4. Packet travels back through WebSocket to browser
5. Packet arrives at Web Worker (NOT UI thread — highlight this separation)
6. Web Worker decodes Opus to PCM
7. PCM flows up to UI thread for playback through speakers

Show both flows operating simultaneously (full-duplex), with packets crossing in the pipe. End with a label: "Full-duplex real-time voice — encoding, transport, and decoding all happening concurrently."

Use a dark background with clear color coding for each component.
-->

---

## The Backend: FastAPI and Async Everything

The server tying all of this together is built on **FastAPI**, a modern Python web framework that embraces `async/await` throughout. This is not merely a style choice — it's an architectural necessity. When a user uploads a brain scan, the processing pipeline (conversion → validation → possible reconstruction → registration → segmentation → radiomics → LLM analysis) can take minutes. If the server blocked on each request, a single upload would freeze the entire application.

### Why Async Matters Here

FastAPI's async architecture means the server can handle file uploads, serve visualization data, and stream chat responses *concurrently*, even on a single thread. Long-running operations like segmentation run as **background tasks** — the endpoint returns immediately with a session ID, and the client polls a `/status` endpoint or listens for SSE updates.

The server uses **Uvicorn** as its ASGI (Asynchronous Server Gateway Interface) server, and **Pydantic** models for request/response validation — which means every API endpoint has automatically generated documentation (Swagger UI at `/docs`) and type-safe data handling.

### Session Management: The Simple Choice

Every upload to NeuroVision creates a **session** identified by a UUID — a universally unique identifier generated at upload time that threads through every subsequent API call, file path, and background task. This UUID is the spine of the entire workflow: the frontend stores it and includes it in every request; the backend uses it to locate files, track processing state, and organize results.

The *transient* state — which session is currently processing, what stage it's in, whether segmentation is complete — lives in a Python dictionary in server memory. This is a deliberate trade-off: in-memory storage means zero infrastructure overhead (no Redis, no database), but it also means the application is single-instance only. If the server restarts, transient state is lost (though the persistent artifacts survive). The codebase explicitly notes this as something that should become Redis or a database in a production multi-instance deployment — but for a tool typically run locally or as a single-server service, the simplicity is pragmatically correct.

The *persistent* data — everything that matters long-term — lives on the filesystem in a predictable directory structure:

```
uploads/{session_id}/              ← Raw input: DICOM folders and NIfTI files
results/{session_id}/              ← Everything generated during analysis
    ├── segmentation_mask.nii.gz   ← Segmentation output (the tumor map)
    ├── analysis_result.json       ← Radiomics features + LLM clinical assessment (merged)
    └── chats/                     ← Conversation histories (one JSON per conversation)
```

This convention — a UUID as the organizing key, with a mirrored directory structure for inputs and outputs — means any service in the backend can locate any artifact for any session with nothing more than the session ID. It's simple, debuggable (you can `ls` a session directory and immediately see what's been computed), and portable (zip it up and you have a shareable project).

### The Lifespan Pattern

FastAPI's **lifespan handler** manages model loading on startup and cleanup on shutdown. This is important because loading a 3D U-Net into memory takes several seconds and consumes significant RAM — you want it loaded once when the server starts, not on every request.

---

## The Frontend: React, Three.js, and the Art of 3D in a Browser

The frontend is where all the backend computation becomes *tangible*. It's built with **React 19** (using concurrent features for responsive UI), **Vite** for fast development builds, and **Tailwind CSS** for styling.

### 3D Visualization: Three.js in React

Rendering a 3D brain volume in a web browser is genuinely non-trivial. NeuroVision uses **Three.js** — the dominant WebGL library — wrapped in **@react-three/fiber**, which lets you compose 3D scenes declaratively using React components.

The `Viewer3D.jsx` component fetches volume data from the `/api/visualize/{session_id}/volume-texture` endpoint, which returns base64-encoded modality textures (FLAIR, T1ce, and optionally T2/T1) plus a single label mask texture (`mask_data`) containing all tumor classes in a single channel (values 0–3), along with class coloring metadata. These are decoded into `Uint8Array` buffers and uploaded to the GPU as **Three.js `Data3DTexture`** objects — one for the selected modality volume and one for the mask. The renderer uses a custom **Maximum Intensity Projection (MIP) shader** — a GLSL fragment shader that raymarches through both textures, sampling at regular intervals along each view ray. The shader reads the mask value at each sample point and applies the corresponding tumor class color (red for necrotic, green for edema, yellow for enhancing) based on `selectedClasses` uniform flags — class filtering and coloring happen entirely in the shader, not through separate per-class texture payloads. This produces the characteristic "X-ray" visualization where tumor regions are highlighted with their diagnostic colors. The **@react-three/drei** library provides pre-built utilities like camera controls (orbit, zoom, pan) that would be tedious to implement from scratch.

### Orthogonal Slice Viewing

The orthogonal slice viewer is built directly into `MriViewPage.jsx` — not as a separate component. The page renders three perpendicular 2D planes — **Axial** (top-down), **Coronal** (front-back), and **Sagittal** (side-to-side) — as base64-encoded PNG images fetched from the backend's `/api/visualize/{session_id}/slices` endpoint. Each plane has a range slider for navigating through slices, and the tumor segmentation mask is overlaid with color-coded classes (red for necrotic, green for edema, yellow for enhancing), giving radiologists the familiar multi-planar reconstruction view they use in clinical practice. A `SliceViewer.jsx` component exists in the codebase but is **unused** — the slice viewing logic lives entirely within `MriViewPage`.

### Application Routing and Structure

The `UploadPage` lives at the root route (`/`). After upload, the application navigates to `/dashboard`, where `DashboardShell.jsx` takes over. The shell does not use conventional React Router sub-routes for its two child pages — instead, it renders **both** `MriViewPage` and `AiAnalysisPage` simultaneously and toggles their visibility using CSS (`block`/`hidden` classes) based on the URL path. This keeps both pages mounted in the DOM, preserving their state (3D viewer camera position, analysis scroll position) when the user switches tabs. If the uploaded scan needs NeSVoR reconstruction, the shell intercepts and renders the `ReconstructionPanel` instead, which includes a manual "skip reconstruction" path.

React Router handles client-side navigation, and the `useSession` hook manages the session ID that threads through every API call.

### PDF Report Export

The analysis culminates in a downloadable PDF report generated client-side using **jsPDF** and **jsPDF-autotable**. This report can be toggled between two modes: a **Patient View** (simplified language, patient-friendly explanations) and a **Radiologist View** (technical terminology, comprehensive findings). The report is generated entirely in the browser — no server round-trip needed.

---

## The Conversion and Registration Pipeline

Between upload and analysis lies a critical preprocessing pipeline that transforms raw, potentially incomplete scanner output into clean, aligned volumes ready for segmentation.

### DICOM to NIfTI: dcm2niix and Fallbacks

The conversion service (`backend/services/dicom_converter.py`) first attempts conversion using `dcm2niix`, which handles the vast majority of DICOM files correctly and produces JSON sidecars with metadata. When `dcm2niix` fails (non-standard DICOM encodings do exist in the wild), the service falls back to **pydicom** for manual parsing.

Missing slices are detected through two complementary mechanisms. First, the `dcm2niix` conversion tool itself produces warnings about irregular spacing — the converter parses `dcm2niix`'s combined stdout/stderr output using **regex pattern matching** against phrases like "missing slice," "slice gap," "irregular slice spacing," and "non-uniform slice" (eight patterns in total). Second, when `dcm2niix` fails and the **pydicom fallback** is used, the converter checks whether the resulting slice count falls below a minimum threshold of **80 slices** — volumes below this threshold are flagged as having missing data. In either case, the system flags the volume for possible NeSVoR reconstruction, but the user can choose to skip it.

### Modality Registration: A Post-Reconstruction Step

Even though FLAIR, T1ce, T1, and T2 scans are of the *same patient's brain*, they're often acquired at slightly different positions or angles. Before you can meaningfully compare intensities across modalities (as radiomics does), you need to **register** them — align them into a common coordinate system.

Critically, registration in NeuroVision is **not a general preprocessing step** — it only occurs within the NeSVoR reconstruction path. When the system detects missing slices and runs NeSVoR to reconstruct the T2 volume, it then registers the reconstructed T2 against the other modalities. If no reconstruction is needed, modalities are assumed to be already aligned (as they typically are for well-acquired clinical scans from the same session).

The registration service uses **SimpleITK** to perform rigid 3D registration (translation + rotation, no deformation). It initializes alignment by centering the voxel grids, then optimizes using **Mattes Mutual Information** as the similarity metric — a measure specifically designed for comparing images with different intensity distributions (which is exactly the case when comparing FLAIR to T1ce). The optimizer runs gradient descent with an adaptive step size for up to 100 iterations.

---

## Project Packaging: The .nvis Format

The session directory structure described above is powerful for a running server, but it's tied to the local filesystem. What if you need to share an analysis with a colleague, archive it for future reference, or move it to a different machine? NeuroVision solves this with its own file format: `.nvis` — short for NeuroVision project file.

A `.nvis` file is simply a ZIP archive with a specific internal structure, managed by the project service at `backend/services/project_service.py`:

```
manifest.json          ← Project metadata, timestamps, FORMAT_VERSION = "1.0.0"
inputs/                ← Original DICOM/NIfTI files as uploaded
reconstructed/         ← Reconstructed 3D volumes (if NeSVoR was applied)
registered/            ← Modalities after SimpleITK alignment
results/               ← Segmentation masks, analysis outputs
nesvor_model/          ← Neural network checkpoint and weights (if INR was used)
analysis/              ← Radiomics features and statistical summaries
chat/                  ← Full conversation history with LLM interactions
```

The design is deliberate: everything needed to reproduce or review an analysis is included in a single portable file. The original input files are preserved (so you can re-run processing with different parameters), the trained NeSVoR model checkpoint is included (so you don't need to re-train the reconstruction network), and the full conversation history is archived (so the clinical discussion is never lost). The `FORMAT_VERSION = "1.0.0"` field in `manifest.json` exists for forward compatibility — future versions of NeuroVision can check this field and handle older project files gracefully.

Accessing `.nvis` projects is handled through two specific endpoints: **`/api/project/save/{session_id}`** (which bundles the session directory into a downloadable ZIP) and **`/api/project/load`** (which accepts an uploaded `.nvis` file and restores the session). The persistent data lives in `uploads/{session_id}/` for raw inputs and `results/{session_id}/` for generated outputs. Because the format is just ZIP with a convention, it's also trivially inspectable — any standard archive tool can open it, making it both machine-readable and human-debuggable.

---

## Communication Protocols: REST, SSE, and WebSockets

NeuroVision uses three distinct communication patterns, each chosen for a specific reason:

**REST (HTTP/JSON)** handles the majority of interactions: uploading files, starting analyses, retrieving results. It's stateless, well-understood, and has excellent tooling. Every REST endpoint uses standard HTTP verbs (GET for retrieval, POST for creation, DELETE for removal) and returns JSON.

**Server-Sent Events (SSE)** handle chat streaming. SSE is one-way (server → client), built on plain HTTP, and supports automatic reconnection. For streaming LLM responses token-by-token, this is strictly simpler than WebSockets — you don't need the bidirectional capability and you benefit from HTTP's built-in features.

**WebSockets** handle voice communication. This is the only truly bidirectional, persistent connection in the application. The overhead is higher than REST or SSE, but voice requires simultaneous sending and receiving of audio data — you can't do that with request-response or one-way streaming.

The choice of protocol at each integration point isn't arbitrary; it reflects the *nature of the data flow* at that point.

---

## Clinical Concepts: What the Software Is Actually Assessing

Understanding the clinical concepts isn't optional — they're the reason every technical decision was made.

### Tumor Classification

The 3D U-Net's four-class output maps directly to clinical significance. **Necrotic core** (Class 1) indicates tissue death — tumors with large necrotic cores tend to be more aggressive. **Edema** (Class 2) is the inflammatory swelling around the tumor — its extent affects surgical planning because you need to decide how much of it to resect. **Enhancing tumor** (Class 3) is the active, vascularized growth front — this is the primary treatment target.

The LLM then classifies the overall tumor type (glioma, meningioma, pituitary adenoma, metastasis) using both the visual appearance and quantitative radiomics features. It localizes the tumor anatomically (hemisphere, lobe, depth) and assesses prognostic markers: risk scoring, mass effect (midline shift, ventricular compression), and estimated behavior.

### Two Audiences, Two Languages

The clinical report system reflects a fundamental truth in medical communication: patients and radiologists need different things. The **Patient View** uses simplified language and focuses on what the findings mean for the patient. The **Radiologist View** uses technical terminology, provides comprehensive findings and measurements, and includes recommendations for further imaging or intervention. This dual-mode design is embedded in the LLM prompts — the same underlying data produces entirely different outputs depending on the target audience.

---

## How It All Fits Together

NeuroVision is, at its heart, a **pipeline**: raw data enters at one end, and clinical insight emerges at the other. But it's not a simple linear pipeline — it's a graph with branches, optional paths, and feedback loops.

<!-- VIDEO_PROMPT
Create a Manim animation showing the complete NeuroVision data flow as an animated pipeline diagram.

Start with an icon of a brain MRI scanner on the far left producing DICOM files (show file icons streaming out).

Step 1 — Ingestion: DICOM files flow into a "dcm2niix Converter" box. Show it outputting NIfTI volumes (single cube icons) on one path, and a "Metadata JSON" document on a secondary path.

Step 2 — Validation: The NIfTI volume passes through a "Slice Validator" diamond (decision node). Animate two paths forking: if slices are missing (red path), the volume flows to a "NeSVoR Reconstruction" box where a neural network icon fills in the gaps, producing a complete volume. If slices are complete (green path), it bypasses NeSVoR.

Step 3 — Registration: Both paths converge at a "SimpleITK Registration" box. Show multiple modalities (FLAIR, T1ce, optionally T1, T2) entering as separate cubes and exiting as a single aligned multi-channel cube.

Step 4 — Segmentation: The aligned volume enters the "3D U-Net" box. Show it processing the volume and outputting a color-coded segmentation mask (4 colors for 4 classes).

Step 5 — Fork into two parallel paths:
  a) "Visualization" — volume and mask flow to a "Three.js Renderer" producing a 3D brain view (with MIP shader) and orthogonal slices (show small browser window icons)
  b) "Radiomics" — mask + modalities flow to "Feature Extractor" producing a JSON document

Step 6 — LLM Analysis: The radiomics JSON and selected slices flow into an "LLM Provider" box (show logos of OpenAI, Anthropic, Google). Output: "Clinical Assessment JSON."

Step 7 — Interactive Layer: Show three interaction modes branching from the assessment:
  a) "Chat (SSE)" — showing text streaming
  b) "Voice (WebSocket)" — showing audio waveforms flowing both directions  
  c) "PDF Export" — showing a document icon being generated

End with all paths converging on a browser window showing the full NeuroVision UI with 3D view, slices, analysis, and chat visible simultaneously. Label: "From scanner to clinical insight — the complete NeuroVision pipeline."

Use a dark background. Animate each step sequentially with data visually flowing between stages. Color-code the pipeline stages: blue for preprocessing, green for ML, orange for analysis, purple for interaction.
-->

Here is the mental model to carry with you:

1. **Data arrives** as DICOM or NIfTI — the medical imaging standards that encode 3D volumes of the brain across multiple MRI modalities.

2. **Preprocessing** converts, validates, optionally reconstructs missing slices (NeSVoR), and registers all modalities into a common coordinate space — ensuring the downstream models receive clean, aligned input.

3. **The 3D U-Net** performs voxel-level tumor segmentation, classifying every point in the volume into one of four clinically meaningful classes.

4. **Radiomics** transforms the segmentation into hundreds of quantitative features — morphological, intensity, and texture descriptors that characterize the tumor in ways the human eye cannot.

5. **The LLM layer** synthesizes visual evidence (MRI slices) and quantitative evidence (radiomics) into structured clinical assessments, with radiomics preloaded into the chat agent's system prompt and **visualization tools** (`render_segmented_mri_slice`, `annotate_mri_slice`) enabling interactive exploration. A **safety/sanitization layer** operates on both ends: the backend strips reasoning traces (e.g., `<think>`, `<analysis>` blocks) and hallucinated inline image payloads before emitting responses, and the frontend's `useCopilotChat` hook applies a second pass to remove any remaining fabricated base64 image data from the displayed text.

6. **The frontend** renders everything — 3D volumes via Three.js/WebGL, orthogonal slices, radiomics reports, streaming chat, and real-time voice — in a responsive React application.

7. **Communication protocols** are chosen to match the data flow pattern: REST for request-response, SSE for one-way streaming, WebSockets for bidirectional audio.

8. **Session management** threads a UUID through every layer, organizing all artifacts — from raw uploads to final reports — in a consistent filesystem structure that can be bundled into a portable `.nvis` project file.

Every technology in the stack exists because a specific problem demanded it. The 3D U-Net exists because tumors are three-dimensional structures. NeSVoR exists because real-world scans have missing data. LangGraph exists because static reports aren't enough — clinicians need to ask questions. WebSockets exist because voice is bidirectional. Three.js exists because radiologists think in three dimensions. None of these choices are arbitrary; each is the minimum-complexity solution to a real constraint. That's the deepest lesson this codebase teaches: good architecture is the art of choosing the right tool for each specific problem, and composing those tools cleanly.
