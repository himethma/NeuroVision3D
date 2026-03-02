import { useEffect, useRef } from 'react';

/**
 * Animated circular waveform visualizer driven by a Web Audio AnalyserNode.
 * Draws a pulsing orb that responds to audio amplitude.
 *
 * @param {{ analyserNode: AnalyserNode | null, isActive: boolean }} props
 */
export default function VoiceWaveform({ analyserNode, isActive }) {
  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const size = 240;
    canvas.width = size * 2; // retina
    canvas.height = size * 2;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.scale(2, 2);

    const cx = size / 2;
    const cy = size / 2;
    const baseRadius = 60;
    const maxGrow = 30;

    const dataArray = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;

    function draw() {
      ctx.clearRect(0, 0, size, size);

      let amplitude = 0;
      if (analyserNode && dataArray) {
        analyserNode.getByteFrequencyData(dataArray);
        // Average the lower frequency bins for a smoother response
        let sum = 0;
        const bins = Math.min(32, dataArray.length);
        for (let i = 0; i < bins; i++) {
          sum += dataArray[i];
        }
        amplitude = sum / (bins * 255); // normalize to 0-1
      }

      const radius = baseRadius + amplitude * maxGrow;

      // Outer glow
      const gradient = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius * 1.6);
      gradient.addColorStop(0, `rgba(99, 102, 241, ${0.15 + amplitude * 0.2})`);
      gradient.addColorStop(0.5, `rgba(99, 102, 241, ${0.05 + amplitude * 0.08})`);
      gradient.addColorStop(1, 'rgba(99, 102, 241, 0)');
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.6, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();

      // Main orb
      const orbGradient = ctx.createRadialGradient(cx - 10, cy - 10, 0, cx, cy, radius);
      orbGradient.addColorStop(0, 'rgba(139, 142, 255, 0.9)');
      orbGradient.addColorStop(0.6, 'rgba(99, 102, 241, 0.8)');
      orbGradient.addColorStop(1, 'rgba(79, 70, 229, 0.6)');
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = orbGradient;
      ctx.fill();

      // Inner highlight
      ctx.beginPath();
      ctx.arc(cx - radius * 0.2, cy - radius * 0.2, radius * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fill();

      animFrameRef.current = requestAnimationFrame(draw);
    }

    if (isActive) {
      draw();
    } else {
      // Static idle state
      const gradient = ctx.createRadialGradient(cx - 10, cy - 10, 0, cx, cy, baseRadius);
      gradient.addColorStop(0, 'rgba(139, 142, 255, 0.6)');
      gradient.addColorStop(1, 'rgba(79, 70, 229, 0.3)');
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();
    }

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [analyserNode, isActive]);

  return (
    <canvas
      ref={canvasRef}
      className="block"
    />
  );
}
