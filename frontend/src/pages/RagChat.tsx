import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertCircle, FileText, RotateCcw } from "lucide-react";
import ChatInput from "@/components/ChatInput";
import ChatMessageList from "@/components/ChatMessageList";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { chatWithRag, resetRagStore, uploadPDF } from "@/lib/api";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const storageKeys = {
  messages: "policyagentx-rag-chat-messages",
  fileName: "policyagentx-rag-chat-file",
};

const introMessage: Message = {
  id: "rag-intro",
  role: "assistant",
  content:
    "Upload a policy document (PDF, DOCX, TXT, MD, CSV, or JSON) and ask questions against it. Relevant passages are retrieved from ChromaDB to ground each answer.",
};

const isStaleRagErrorMessage = (msg: Message): boolean => {
  if (msg.role !== "assistant") return false;
  const lower = (msg.content || "").trim().toLowerCase();
  if (msg.id.endsWith("-pending") || msg.id.endsWith("-error")) return true;
  return (
    lower.startsWith("error:") ||
    lower.includes("api error:") ||
    lower.includes("searching the indexed document") ||
    lower.includes("failed to connect to backend")
  );
};

const RagChatPage = () => {
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([introMessage]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  useEffect(() => {
    const savedMessages = localStorage.getItem(storageKeys.messages);
    const savedFileName = localStorage.getItem(storageKeys.fileName);

    if (savedMessages) {
      try {
        const parsed = JSON.parse(savedMessages);
        const cleaned = Array.isArray(parsed)
          ? parsed.filter((m: Message) => !isStaleRagErrorMessage(m))
          : [];
        if (cleaned.length > 0) {
          setMessages(cleaned);
        }
      } catch {
        setMessages([introMessage]);
      }
    }

    if (savedFileName) {
      setUploadedFileName(savedFileName);
    }
  }, []);

  useEffect(() => {
    const cleanToSave = messages.filter((m) => !isStaleRagErrorMessage(m));
    localStorage.setItem(storageKeys.messages, JSON.stringify(cleanToSave));
  }, [messages]);

  useEffect(() => {
    if (uploadedFileName) {
      localStorage.setItem(storageKeys.fileName, uploadedFileName);
    } else {
      localStorage.removeItem(storageKeys.fileName);
    }
  }, [uploadedFileName]);

  const statusText = useMemo(() => {
    if (uploading) return "Indexing document...";
    if (loading) return "Retrieving context...";
    if (uploadedFileName) return `Indexed: ${uploadedFileName}`;
    return "No document indexed";
  }, [loading, uploading, uploadedFileName]);

  const pushAssistantMessage = (content: string) => {
    setMessages((prev) => prev.concat([{ id: `${Date.now()}-assistant`, role: "assistant", content }]));
  };

  const handleSendMessage = async (message: string) => {
    const userMessage: Message = { id: `${Date.now()}-user`, role: "user", content: message };
    const pendingId = `${Date.now()}-pending`;

    setLoading(true);
    setMessages((prev) =>
      prev.concat([userMessage, { id: pendingId, role: "assistant", content: "Searching the indexed document..." }])
    );

    try {
      const result = await chatWithRag({ question: message, top_k: 4 });
      setMessages((prev) =>
        prev
          .filter((entry) => entry.id !== pendingId)
          .concat([{ id: `${Date.now()}-answer`, role: "assistant", content: result.answer || "No answer returned." }])
      );
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unable to answer the question.";
      setMessages((prev) =>
        prev
          .filter((entry) => entry.id !== pendingId)
          .concat([{ id: `${Date.now()}-error`, role: "assistant", content: `Error: ${errorMessage}` }])
      );
      toast({
        variant: "destructive",
        title: "Chat failed",
        description: errorMessage,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const result = await uploadPDF(file);
      setUploadedFileName(result.filename || file.name);
      pushAssistantMessage(
        `Indexed ${result.chunks_indexed ?? 0} chunks from ${result.filename || file.name}. You can ask questions now.`
      );
      toast({
        title: "Document indexed",
        description: result.message || "PDF uploaded successfully.",
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Upload failed.";
      toast({
        variant: "destructive",
        title: "Upload failed",
        description: errorMessage,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleReset = async () => {
    try {
      const result = await resetRagStore();
      setMessages([introMessage]);
      setUploadedFileName(null);
      localStorage.removeItem(storageKeys.messages);
      localStorage.removeItem(storageKeys.fileName);
      toast({
        title: "Vector store reset",
        description: result.message,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Reset failed.";
      toast({
        variant: "destructive",
        title: "Reset failed",
        description: errorMessage,
      });
    }
  };

  const handleNewChat = () => {
    setMessages([introMessage]);
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-background">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-44 pt-8 sm:px-6">
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <p className="section-eyebrow">Document Q&amp;A</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Policy Assistant</h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Upload a policy draft (PDF, DOCX, TXT, MD, CSV, or JSON), index it once, and query specific clauses with grounded retrieval.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className={uploadedFileName ? "status-badge-positive" : "status-badge-neutral"}>
                {statusText}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={handleNewChat} className="gap-1.5 h-8 text-xs">
              <RotateCcw className="h-3.5 w-3.5" />
              New chat
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReset}
              className="gap-1.5 h-8 text-xs border-destructive/30 text-destructive hover:bg-danger-subtle hover:text-destructive"
            >
              <AlertCircle className="h-3.5 w-3.5" />
              Reset index
            </Button>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 sm:p-6">
          <ChatMessageList messages={messages} loading={loading || uploading} />
        </div>

        <AnimatePresence>
          {uploadedFileName && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle px-4 py-3"
            >
              <div className="flex items-center gap-2.5 text-xs text-foreground">
                <FileText className="h-4 w-4 text-accent" />
                <span>Indexed document: <strong className="font-medium">{uploadedFileName}</strong></span>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={handleReset} className="h-7 text-xs">
                Clear
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-background/95 backdrop-blur-md">
        <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
          <ChatInput
            onSendMessage={handleSendMessage}
            onUpload={handleUpload}
            isLoading={loading}
            isUploading={uploading}
          />
        </div>
      </div>
    </div>
  );
};

export default RagChatPage;
