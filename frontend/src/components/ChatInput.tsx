import React, { useState, useEffect, useRef } from "react";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import UploadButton from "./UploadButton";
import { cn } from "@/lib/utils";

const placeholders = [
  "Increase fuel tax by 5% in Karnataka...",
  "Expand agricultural subsidy by 10% across India...",
  "Reduce GST by 2% for essential exports...",
];

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  onUpload?: (file: File) => void;
  isLoading?: boolean;
}

const ChatInput: React.FC<ChatInputProps> = ({ onSendMessage, onUpload, isLoading }) => {
  const [value, setValue] = useState("");
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % placeholders.length);
    }, 4500);
    return () => clearInterval(interval);
  }, []);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (value.trim() && !isLoading) {
      onSendMessage(value.trim());
      setValue("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto">
      <div
        className={cn(
          "rounded-lg border bg-card transition-colors duration-150",
          isFocused ? "border-foreground/40 ring-2 ring-ring/15" : "border-border shadow-sm"
        )}
      >
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          rows={1}
          placeholder={placeholders[placeholderIndex]}
          className="w-full min-h-[46px] max-h-32 border-none bg-transparent px-3.5 pt-3 pb-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/80 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none"
        />

        <div className="flex items-center justify-between px-2 pb-2 pt-1">
          <div className="flex items-center gap-1">
            <UploadButton onUpload={onUpload} disabled={isLoading || !onUpload} />
            <span className="hidden sm:inline text-xs text-muted-foreground">
              {onUpload ? "Attach PDF" : "Enter to simulate"}
            </span>
          </div>

          <Button
            onClick={handleSubmit}
            disabled={!value.trim() || isLoading}
            size="icon"
            aria-label="Send policy prompt"
            className={cn(
              "h-8 w-8 rounded-md transition-colors",
              value.trim() && !isLoading
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "bg-secondary text-muted-foreground"
            )}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        Results are AI-generated estimates for Indian policy analysis.
      </p>
    </div>
  );
};

export default ChatInput;
