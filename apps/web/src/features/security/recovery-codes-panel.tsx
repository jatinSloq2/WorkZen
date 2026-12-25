'use client';

import { Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { saveBlob } from './download';

/** The ten codes, with copy and download. They are shown once, so the wording says so. */
export function RecoveryCodesPanel({ codes }: { codes: string[] }) {
  const text = codes.join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Recovery codes copied');
    } catch {
      toast.error('Couldn’t copy. Select the codes and copy them by hand.');
    }
  }

  function download() {
    const file = `Workhuddle recovery codes\n\nEach code works once. Keep this file somewhere safe.\n\n${text}\n`;
    saveBlob(new Blob([file], { type: 'text/plain' }), 'workhuddle-recovery-codes.txt');
  }

  return (
    <div className="space-y-3">
      <Alert variant="warning">
        <p>
          Save these codes now. We show them only once. Each one signs you in once if you lose
          your authenticator.
        </p>
      </Alert>
      <ul
        aria-label="Recovery codes"
        className="grid grid-cols-2 gap-2 rounded-card border-2 border-border-strong bg-surface p-3 font-mono text-[13px]"
      >
        {codes.map((code) => (
          <li key={code} className="select-all tabular-nums">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={copy}>
          <Copy className="size-4" aria-hidden /> Copy
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={download}>
          <Download className="size-4" aria-hidden /> Download
        </Button>
      </div>
    </div>
  );
}
