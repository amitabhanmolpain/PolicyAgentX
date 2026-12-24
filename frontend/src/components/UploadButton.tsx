import React from "react";
import { Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";

export const SUPPORTED_DOCUMENT_ACCEPT =
  ".pdf,.docx,.txt,.md,.csv,.json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv,application/json";

interface UploadButtonProps {
  onUpload?: (file: File) => void;
  disabled?: boolean;
  loading?: boolean;
}

const UploadButton: React.FC<UploadButtonProps> = ({ onUpload, disabled, loading }) => {
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUpload) {
      onUpload(file);
    }
    e.currentTarget.value = "";
  };

  return (
    <div className="relative">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept={SUPPORTED_DOCUMENT_ACCEPT}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Upload policy document"
        title="Policy documents only (PDF, DOCX, TXT, MD, CSV, JSON · max 10 MB)"
        onClick={handleClick}
        disabled={disabled || loading}
        className="h-8 w-8 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
      </Button>
    </div>
  );
};

export default UploadButton;
