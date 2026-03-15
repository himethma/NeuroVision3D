import { useEffect, useRef } from 'react';

/**
 * Compact inline visualiser + controls shown in the chat input area
 * when voice mode is active.  Replaces the textarea.
 */
export default function VoiceModeIndicator({
  analyserNode,
  isActive,
  status,
  isMuted,
  onStop,
  onMute,
}) {
  const canvasRef = useRef(null);
  const animRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isActive) return;

    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const barCount = 24;
    const barWidth = 3;
    const gap = (w - barCount * barWidth) / (barCount + 1);

    const dataArray = analyserNode
      ? new Uint8Array(analyserNode.frequencyBinCount)
      : null;

    function draw() {
      ctx.clearRect(0, 0, w, h);

      if (analyserNode && dataArray) {
        analyserNode.getByteFrequencyData(dataArray);
      }

      for (let i = 0; i < barCount; i++) {
        const value = dataArray ? dataArray[i * 2] / 255 : 0.1;
        const barH = Math.max(4, value * h * 0.8);
        const x = gap + i * (barWidth + gap);
        const y = (h - barH) / 2;

        ctx.fillStyle = isMuted ? '#94a3b8' : '#6366f1';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, 1.5);
        ctx.fill();
      }

      animRef.current = requestAnimationFrame(draw);
    }

    draw();
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [analyserNode, isActive, isMuted]);

  const label = {
    connecting: 'Connecting...',
    connected: isMuted ? 'Muted' : 'Listening...',
    error: 'Error',
  }[status] || '';

  return (
    <div className="flex items-center gap-3 flex-1 px-4 py-3">
      <canvas
        ref={canvasRef}
        width={200}
        height={32}
        className="flex-1 h-8"
      />
      <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
        {label}
      </span>

      {/* Mute toggle */}
      <button
        onClick={onMute}
        className={`p-2 rounded-full transition-colors ${
          isMuted
            ? 'text-red-500 bg-red-50 hover:bg-red-100'
            : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/50'
        }`}
        type="button"
        title={isMuted ? 'Unmute' : 'Mute'}
      >
        <span className="material-symbols-outlined text-[20px]">
          {isMuted ? 'mic_off' : 'mic'}
        </span>
      </button>

      {/* Stop voice mode */}
      <button
        onClick={onStop}
        className="p-2.5 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors flex items-center justify-center"
        type="button"
        title="Stop voice mode"
      >
        <span className="material-symbols-outlined text-[18px]">stop</span>
      </button>
    </div>
  );
}
