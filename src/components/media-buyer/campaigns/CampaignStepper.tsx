"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface CampaignStepperProps {
  currentStep: number; // 1, 2, 3, or 4
  onStepClick?: (step: number) => void;
}

const STEPS = [
  { step: 1, label: "Brand Selection" },
  { step: 2, label: "Program Selection" },
  { step: 3, label: "Campaign Configurator" },
  { step: 4, label: "Review & Submit" },
];

export function CampaignStepper({ currentStep, onStepClick }: CampaignStepperProps) {
  return (
    <div className="mb-8">
      <div className="grid grid-cols-4 max-w-2xl mx-auto">
        {STEPS.map((s, index) => {
          const isCompleted = currentStep > s.step;
          const isActive = currentStep === s.step;
          const isPending = currentStep < s.step;
          // Step 1 cannot be navigated back to once completed
          const canClick = onStepClick && isCompleted && s.step !== 1;
          const isLast = index === STEPS.length - 1;

          return (
            <div
              key={s.step}
              onClick={() => canClick && onStepClick(s.step)}
              className={cn(
                "relative flex flex-col items-center select-none",
                canClick ? "cursor-pointer" : "cursor-default"
              )}
            >
              {/* Connecting line to the next step */}
              {!isLast && (
                <div className="absolute top-[18px] left-1/2 w-full h-0.5 bg-gray-200 -translate-y-1/2 z-0">
                  <div
                    className={cn(
                      "h-full bg-primary transition-all duration-300",
                      isCompleted ? "w-full" : "w-0"
                    )}
                  />
                </div>
              )}

              {/* Step Circle */}
              <div
                className={cn(
                  "relative z-10 w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-200 shadow-xs",
                  isCompleted &&
                    "bg-emerald-600 text-white",
                  isCompleted && canClick && "hover:bg-emerald-700",
                  isActive &&
                    "bg-primary text-white ring-4 ring-primary/20",
                  isPending &&
                    "bg-white border-2 border-gray-200 text-gray-400"
                )}
              >
                {isCompleted ? (
                  <Check className="w-5 h-5 text-white stroke-[2.5]" />
                ) : (
                  <span>{s.step}</span>
                )}
              </div>

              {/* Step Label */}
              <span
                className={cn(
                  "text-xs mt-2 text-center px-1 whitespace-nowrap",
                  isActive && "font-bold text-primary",
                  isCompleted && "font-semibold text-gray-800",
                  isPending && "font-medium text-gray-400"
                )}
              >
                {s.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
