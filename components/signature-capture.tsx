"use client";

import { useState, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { uploadSignatureImage } from "@/app/actions/vouchers";

export interface SignaturePayload {
  signatureType: "TYPED" | "UPLOADED";
  signatureValue: string;
  signedDate: string;
}

interface Props {
  userName: string;
  previousTyped?: string | null;
  previousUploaded?: string | null;
  onComplete: (payload: SignaturePayload) => void;
  onCancel: () => void;
}

const CURSIVE_FONT = "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive";

function todayStr(): string {
  return new Date().toISOString().split("T")[0];
}

export function SignatureCapture({ userName, previousTyped, previousUploaded, onComplete, onCancel }: Props) {
  const [mode, setMode] = useState<"TYPED" | "UPLOADED">("TYPED");
  const [typedValue, setTypedValue] = useState<string>("");
  const [uploadedUrl, setUploadedUrl] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [signedDate, setSignedDate] = useState<string>(todayStr());
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File | null) {
    setError(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("Signature image must be 2MB or smaller.");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("signature", file);
      const result = await uploadSignatureImage(fd);
      if (result.ok) {
        setUploadedUrl(result.url);
      } else {
        setError(result.error);
      }
    } finally {
      setUploading(false);
    }
  }

  function handleSign() {
    setError(null);
    if (!signedDate) {
      setError("Please choose a signature date.");
      return;
    }
    if (mode === "TYPED") {
      if (!typedValue.trim()) {
        setError("Please type your name to sign.");
        return;
      }
      onComplete({ signatureType: "TYPED", signatureValue: typedValue.trim(), signedDate });
    } else {
      if (!uploadedUrl) {
        setError("Please upload a signature image.");
        return;
      }
      onComplete({ signatureType: "UPLOADED", signatureValue: uploadedUrl, signedDate });
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
      <div>
        <p className="text-sm font-semibold text-gray-900">Signing as {userName}</p>
        <p className="text-xs text-gray-500 mt-0.5">Choose how you would like to add your signature.</p>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMode("TYPED")}
          className={[
            "rounded-lg border-2 px-3 py-2 text-sm font-medium transition-all",
            mode === "TYPED" ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
          ].join(" ")}
        >
          Type signature
        </button>
        <button
          type="button"
          onClick={() => setMode("UPLOADED")}
          className={[
            "rounded-lg border-2 px-3 py-2 text-sm font-medium transition-all",
            mode === "UPLOADED" ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
          ].join(" ")}
        >
          Upload signature image
        </button>
      </div>

      {/* TYPE mode */}
      {mode === "TYPED" && (
        <div className="space-y-2">
          <Label>Type your full name exactly as it should appear</Label>
          <Input
            value={typedValue}
            onChange={(e) => setTypedValue(e.target.value)}
            placeholder="Type your full name"
          />
          <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center">
            {typedValue.trim() ? (
              <span style={{ fontFamily: CURSIVE_FONT }} className="text-3xl text-gray-800">
                {typedValue}
              </span>
            ) : (
              <span className="text-sm text-gray-400">Your signature preview appears here</span>
            )}
          </div>
        </div>
      )}

      {/* UPLOAD mode */}
      {mode === "UPLOADED" && (
        <div className="space-y-2">
          <Label>Upload a signature image (PNG or JPG, max 2MB)</Label>
          <input
            ref={fileRef}
            type="file"
            accept=".png,.jpg,.jpeg"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
            onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
            disabled={uploading}
          />
          {uploading && <p className="text-xs text-gray-400">Uploading…</p>}
          {uploadedUrl && (
            <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-4 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={uploadedUrl} alt="Signature preview" className="mx-auto max-h-20 object-contain" />
            </div>
          )}
        </div>
      )}

      {/* Use previous signature */}
      {(previousTyped || previousUploaded) && (
        <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Use your previous signature</p>
          <div className="flex flex-wrap items-center gap-3">
            {previousTyped && (
              <div className="flex items-center gap-2">
                <span style={{ fontFamily: CURSIVE_FONT }} className="text-xl text-gray-700">{previousTyped}</span>
                <Button
                  type="button"
                  variant="outline"
                  className="text-xs h-7"
                  onClick={() => { setMode("TYPED"); setTypedValue(previousTyped); }}
                >
                  Use this signature
                </Button>
              </div>
            )}
            {previousUploaded && (
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previousUploaded} alt="Previous signature" className="max-h-10 object-contain" />
                <Button
                  type="button"
                  variant="outline"
                  className="text-xs h-7"
                  onClick={() => { setMode("UPLOADED"); setUploadedUrl(previousUploaded); }}
                >
                  Use this signature
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Date */}
      <div className="space-y-1.5 max-w-xs">
        <Label>Date</Label>
        <Input type="date" value={signedDate} onChange={(e) => setSignedDate(e.target.value)} />
      </div>

      {error && <p className="text-xs text-red-500">{error}</p>}

      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button
          type="button"
          onClick={handleSign}
          disabled={uploading}
          className="bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          Sign
        </Button>
      </div>
    </div>
  );
}
