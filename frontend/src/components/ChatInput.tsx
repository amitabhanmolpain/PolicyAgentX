import React, { useState, useEffect, useRef } from "react";
import { ArrowUp, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import UploadButton from "./UploadButton";
import { cn } from "@/lib/utils";

const placeholders = [
  "Increase fuel tax by 5% in Karnataka...",
  "Expand agricultural subsidy by 10% across India...",
  "Or attach a PDF, DOCX, TXT, MD, CSV, or JSON policy document...",
];

export interface AttachedDocument {
  filename: string;
  extension?: string;
  charCount?: number;
  pageCount?: number;
  truncated?: boolean;
}

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  onUpload?: (file: File) => void;
  isLoading?: boolean;
  isUploading?: boolean;
  attachedDocument?: AttachedDocument | null;
  onRemoveAttachment?: () => void;
}

const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  onUpload,
  isLoading,
  isUploading,
  attachedDocument,
  onRemoveAttachment,
}) => {
  const [value, setValue] = useState("");
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % placeholders.length);
    }, 4500);
    return () => clearInterval(interval);
  }, []);

  const canSend = (Boolean(value.trim()) || Boolean(attachedDocument)) && !isLoading && !isUploading;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (canSend) {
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

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onUpload) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onUpload) return;
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onUpload) return;
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !isLoading && !isUploading) {
      onUpload(file);
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "rounded-lg border bg-card transition-colors duration-150",
          isDragging
            ? "border-accent bg-info-subtle ring-2 ring-accent/25"
            : isFocused
              ? "border-foreground/40 ring-2 ring-ring/15"
              : "border-border shadow-sm"
        )}
      >
        {attachedDocument && (
          <div className="px-3 pt-2.5">
            <div className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-surface-subtle px-2.5 py-1.5 text-xs">
              <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="truncate font-medium text-foreground">
                {attachedDocument.filename}
              </span>
              {attachedDocument.pageCount && attachedDocument.pageCount > 1 && (
                <span className="shrink-0 text-[11px] text-muted-foreground metric-value">
                  {attachedDocument.pageCount}p
                </span>
              )}
              {typeof attachedDocument.charCount === "number" && (
                <span className="hidden sm:inline shrink-0 text-[11px] text-muted-foreground metric-value">
                  {(attachedDocument.charCount / 1000).toFixed(1)}k chars
                  {attachedDocument.truncated ? " (capped)" : ""}
                </span>
              )}
              {onRemoveAttachment && (
                <button
                  type="button"
                  onClick={onRemoveAttachment}
                  aria-label="Remove attached document"
                  className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          rows={1}
          placeholder={
            attachedDocument
              ? "Add optional focus instructions, or press Enter to simulate the document..."
              : placeholders[placeholderIndex]
          }
          className="w-full min-h-[46px] max-h-32 border-none bg-transparent px-3.5 pt-3 pb-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/80 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none"
        />

        <div className="flex items-center justify-between px-2 pb-2 pt-1">
          <div className="flex items-center gap-1.5">
            <UploadButton
              onUpload={onUpload}
              disabled={isLoading || !onUpload}
              loading={isUploading}
            />
            <span className="hidden sm:inline text-xs text-muted-foreground">
              {isUploading
                ? "Validating policy document..."
                : onUpload
                  ? "Policy docs only: PDF, DOCX, TXT, MD, CSV, JSON (max 10 MB)"
                  : "Enter to simulate"}
            </span>
          </div>

          <Button
            onClick={handleSubmit}
            disabled={!canSend}
            size="icon"
            aria-label="Send policy prompt"
            className={cn(
              "h-8 w-8 rounded-md transition-colors",
              canSend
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
