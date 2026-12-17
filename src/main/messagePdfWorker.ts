// The worker thread that reads tape transcripts (Settings → Message → Install the tapes).
// pdfjs in Node has no worker of its own here, so reading ~1,200 PDFs on the main process
// would stall Go live and every other IPC call while it ran. Each request is one PDF.
import { parentPort } from 'node:worker_threads'
import { transcriptFromPdf } from './messagePdf'

export interface PdfJob {
  id: number
  data: Uint8Array
}
export type PdfJobResult =
  | { id: number; ok: true; transcript: Awaited<ReturnType<typeof transcriptFromPdf>> }
  | { id: number; ok: false; error: string }

parentPort?.on('message', (job: PdfJob) => {
  transcriptFromPdf(job.data).then(
    (transcript) => parentPort?.postMessage({ id: job.id, ok: true, transcript } satisfies PdfJobResult),
    (err: unknown) =>
      parentPort?.postMessage({ id: job.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies PdfJobResult)
  )
})
