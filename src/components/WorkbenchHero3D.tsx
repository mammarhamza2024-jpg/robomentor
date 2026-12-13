import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, BookOpen, Camera, Cpu, Plus, Sparkles } from 'lucide-react';

interface WorkbenchHero3DProps {
  onQuickStartMission: (prompt: string) => void;
  onOpenVirtualLab: () => void;
  onOpenVisionScanner?: () => void;
  onOpenCatalog: () => void;
  onOpenCreateManual: () => void;
}

export const WorkbenchHero3D: React.FC<WorkbenchHero3DProps> = ({
  onQuickStartMission,
  onOpenVirtualLab,
  onOpenVisionScanner,
  onOpenCatalog,
  onOpenCreateManual,
}) => {
  const [tilt, setTilt] = useState({ rx: 6, ry: -8 });

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    setTilt({
      rx: Math.max(-10, Math.min(10, -ny * 14 + 4)),
      ry: Math.max(-14, Math.min(14, nx * 18 - 4)),
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
      {/* Left: Calm Quick-Start Cards & Lightweight Links */}
      <div className="lg:col-span-7 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.99 }}
            onClick={() =>
              onQuickStartMission(
                'Build an Obstacle Avoiding Robot from the 400-project library, load Virtual Lab, and give complete BOM, wiring connections, full code, and troubleshooting'
              )
            }
            className="surface-3d-card rounded-lg p-3 text-left flex items-start justify-between gap-2 group"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#172033] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#087EBA] shrink-0" />
                <span>Obstacle Avoiding Robot</span>
              </div>
              <p className="text-[11.5px] text-[#64748B] leading-snug">
                Parts list, L298N + HC-SR04 wiring &amp; Arduino code
              </p>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#8490A3] group-hover:text-[#087EBA] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.99 }}
            onClick={() =>
              onQuickStartMission(
                'Create an ESP32 Wi-Fi telemetry project with BME280, pin its GPIO map, and provide complete BOM, wiring, code, and troubleshooting'
              )
            }
            className="surface-3d-card rounded-lg p-3 text-left flex items-start justify-between gap-2 group"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#172033] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
                <span>ESP32 Smart Sensor Node</span>
              </div>
              <p className="text-[11.5px] text-[#64748B] leading-snug">
                Safe 3.3V pins, I2C wiring &amp; live telemetry
              </p>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[#8490A3] group-hover:text-[#16A36A] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
          </motion.button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs font-medium text-[#64748B]">
          <button
            type="button"
            onClick={onOpenCreateManual}
            className="inline-flex items-center gap-1.5 text-[#172033] hover:text-[#087EBA] transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#087EBA]" />
            <span>New blank project</span>
          </button>
          <span className="text-[#E8ECF1]" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenVirtualLab}
            data-testid="empty-open-virtual-lab-btn"
            className="inline-flex items-center gap-1.5 text-[#172033] hover:text-[#16A36A] transition-colors whitespace-nowrap"
          >
            <Cpu className="w-3.5 h-3.5 text-[#16A36A]" />
            <span>Open Virtual Lab</span>
          </button>
          <span className="text-[#E8ECF1]" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenCatalog}
            data-testid="empty-open-projects-catalog-btn"
            className="inline-flex items-center gap-1.5 text-[#172033] hover:text-[#087EBA] transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#087EBA]" />
            <span>Browse Projects Library</span>
          </button>
          {onOpenVisionScanner && (
            <>
              <span className="text-[#E8ECF1]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenVisionScanner}
                data-testid="empty-open-vision-scanner-btn"
                className="inline-flex items-center gap-1.5 text-[#172033] hover:text-[#087EBA] transition-colors whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#087EBA]" />
                <span>Scan Part (AI Vision)</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Right: Clean Interactive Bench Preview Card */}
      <div
        className="lg:col-span-5 perspective-stage flex items-center justify-center min-h-[164px]"
        onMouseMove={handlePointerMove}
        onMouseLeave={() => setTilt({ rx: 6, ry: -8 })}
      >
        <motion.div
          animate={{ rotateX: tilt.rx, rotateY: tilt.ry }}
          transition={{ type: 'spring', stiffness: 200, damping: 24 }}
          onClick={onOpenVirtualLab}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenVirtualLab();
            }
          }}
          aria-label="Interactive 3D Microcontroller Bench Preview — click to open Virtual Lab"
          className="relative w-full max-w-[270px] h-[160px] rounded-xl bg-[#172033] border border-[#2C3A54] p-3.5 cursor-pointer select-none shadow-[0_14px_26px_-14px_rgba(23,32,51,0.34)]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          <div
            className="absolute inset-0 rounded-2xl opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(8,126,186,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(8,126,186,0.3) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          />

          <div
            className="relative z-10 flex flex-col justify-between h-full"
            style={{ transform: 'translateZ(20px)' }}
          >
            <div className="flex items-center justify-between text-[11px] font-mono text-[#7DD3FC]">
              <span>Virtual Lab</span>
              <span className="text-[#4ADE80]">ERC + Scope</span>
            </div>

            <div className="mx-auto flex items-center gap-3">
              <div
                className="w-14 h-11 rounded-lg bg-[#087EBA]/25 border border-[#087EBA]/50 flex items-center justify-around px-1.5 shadow-md"
                style={{ transform: 'translateZ(14px)' }}
              >
                <span className="w-4 h-4 rounded-full bg-[#F7F8FA] border-2 border-[#64748B]" />
                <span className="w-4 h-4 rounded-full bg-[#F7F8FA] border-2 border-[#64748B]" />
              </div>

              <div
                className="w-20 h-20 rounded-xl bg-[#1E293B] border border-[#087EBA]/60 flex flex-col items-center justify-center shadow-[0_10px_18px_rgba(0,0,0,0.35)] relative"
                style={{ transform: 'translateZ(26px)' }}
              >
                <div className="w-8 h-8 rounded bg-[#0F172A] border border-[#475569] flex items-center justify-center">
                  <Cpu className="w-4 h-4 text-[#38BDF8]" />
                </div>
                <span className="mt-1.5 text-[9px] font-mono text-[#CBD5E1]">
                  MCU + ERC
                </span>
                <div className="absolute -bottom-1.5 inset-x-3 flex justify-between">
                  {[0, 1, 2, 3, 4].map((p) => (
                    <span
                      key={p}
                      className="w-1.5 h-2 rounded-xs bg-[#E5A12B]"
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#CBD5E1]">
              <span>Open interactive circuit bench</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8]" />
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
