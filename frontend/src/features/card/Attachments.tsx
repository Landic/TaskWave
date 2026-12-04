import { clsx } from 'clsx';
import { Download, ImageIcon, Trash2 } from 'lucide-react';
import { forwardRef, useImperativeHandle, useRef, useState, type DragEvent } from 'react';

import {
  MAX_ATTACHMENT_BYTES,
  useDeleteAttachment,
  useUpdateCard,
  useUploadAttachment,
} from '@/features/card/api';
import type { Attachment, Card } from '@/shared/api/types';
import { fileSize, timeAgo } from '@/shared/lib/format';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { IconButton } from '@/shared/ui/IconButton';
import { toast } from '@/shared/ui/toast';

function extensionOf(filename: string): string {
  const ext = filename.includes('.') ? filename.split('.').pop() : '';
  return (ext ?? '').slice(0, 4).toUpperCase() || 'FILE';
}

const TYPE_TONE: Record<string, string> = {
  PDF: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
  PNG: 'bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-300',
  JPG: 'bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-300',
  JPEG: 'bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-300',
};

interface AttachmentRowProps {
  card: Card;
  attachment: Attachment;
  canDelete: boolean;
  canEdit: boolean;
}

function AttachmentRow({ card, attachment, canDelete, canEdit }: AttachmentRowProps) {
  const remove = useDeleteAttachment(card);
  const update = useUpdateCard(card);
  const [confirm, setConfirm] = useState(false);
  const ext = extensionOf(attachment.filename);
  const isCover = card.cover_attachment_id === attachment.id;

  return (
    <li className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-2.5 dark:border-ink-700">
      {attachment.is_image ? (
        <img
          src={attachment.url}
          alt=""
          className="size-11 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-ink-800"
        />
      ) : (
        <span
          aria-hidden="true"
          className={clsx(
            'inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-xs font-bold',
            TYPE_TONE[ext] ?? 'bg-slate-200 text-slate-700 dark:bg-ink-700 dark:text-slate-300',
          )}
        >
          {ext}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <a
          href={attachment.url}
          download={attachment.filename}
          className="block truncate text-sm font-medium hover:underline"
          title={attachment.filename}
        >
          {attachment.filename}
        </a>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {fileSize(attachment.size)} · {attachment.uploaded_by?.name ?? 'Deleted user'} ·{' '}
          <time
            dateTime={attachment.created_at}
            title={new Date(attachment.created_at).toLocaleString()}
          >
            {timeAgo(attachment.created_at)}
          </time>
          {isCover && ' · Cover'}
        </p>
      </div>
      <div className="flex shrink-0">
        {canEdit && attachment.is_image && !isCover && (
          <IconButton
            size="sm"
            label={`Make ${attachment.filename} the cover`}
            icon={<ImageIcon className="size-4" aria-hidden="true" />}
            onClick={() => update.mutate({ cover_attachment_id: attachment.id })}
          />
        )}
        <a
          href={attachment.url}
          download={attachment.filename}
          aria-label={`Download ${attachment.filename}`}
          title="Download"
          className="inline-flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-ink-700"
        >
          <Download className="size-4" aria-hidden="true" />
        </a>
        {canDelete && (
          <IconButton
            size="sm"
            label={`Delete ${attachment.filename}`}
            icon={<Trash2 className="size-4" aria-hidden="true" />}
            onClick={() => setConfirm(true)}
          />
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Delete the attachment?"
        description={`"${attachment.filename}" will be deleted for everyone.`}
        confirmLabel="Delete"
        loading={remove.isPending}
        onClose={() => setConfirm(false)}
        onConfirm={() => remove.mutate(attachment.id, { onSettled: () => setConfirm(false) })}
      />
    </li>
  );
}

export interface AttachmentsHandle {
  /** Opens the file picker (sidebar "Attachment" button) */
  pick: () => void;
}

interface AttachmentsProps {
  card: Card;
  canEdit: boolean;
  /** Admins and owners may delete other people's files */
  canModerate: boolean;
  userId?: string;
}

interface Upload {
  id: number;
  name: string;
  progress: number;
}

let uploadCounter = 0;

export const Attachments = forwardRef<AttachmentsHandle, AttachmentsProps>(function Attachments(
  { card, canEdit, canModerate, userId },
  ref,
) {
  const upload = useUploadAttachment(card);
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);

  useImperativeHandle(ref, () => ({ pick: () => inputRef.current?.click() }), []);

  const send = (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${file.name} is larger than 10 MB.`);
        continue;
      }
      const id = (uploadCounter += 1);
      setUploads((current) => [...current, { id, name: file.name, progress: 0 }]);
      upload.mutate(
        {
          file,
          onProgress: (progress) =>
            setUploads((current) =>
              current.map((item) => (item.id === id ? { ...item, progress } : item)),
            ),
        },
        { onSettled: () => setUploads((current) => current.filter((item) => item.id !== id)) },
      );
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (canEdit && event.dataTransfer.files.length) send(event.dataTransfer.files);
  };

  if (!canEdit && card.attachments.length === 0) return null;

  return (
    <section aria-labelledby="card-attachments-heading" className="flex flex-col gap-3">
      <h3 id="card-attachments-heading" className="text-base font-semibold">
        Attachments
      </h3>
      {card.attachments.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {card.attachments.map((attachment) => (
            <AttachmentRow
              key={attachment.id}
              card={card}
              attachment={attachment}
              canEdit={canEdit}
              canDelete={canEdit && (canModerate || attachment.uploaded_by?.id === userId)}
            />
          ))}
        </ul>
      )}
      {uploads.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploads">
          {uploads.map((item) => (
            <li key={item.id} className="text-sm">
              <div className="flex justify-between gap-2">
                <span className="truncate">{item.name}</span>
                <span className="text-slate-500">{Math.round(item.progress * 100)}%</span>
              </div>
              <div
                role="progressbar"
                aria-label={`Uploading ${item.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(item.progress * 100)}
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-ink-700"
              >
                <div
                  className="h-full bg-primary-600"
                  style={{ width: `${item.progress * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        // The drop zone is an extra way to upload; the "choose" button is the accessible one
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={clsx(
            'rounded-xl border-2 border-dashed px-4 py-3 text-center text-sm text-slate-600 transition-colors dark:text-slate-400',
            dragging
              ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30'
              : 'border-slate-300 dark:border-ink-600',
          )}
        >
          Drop files here or{' '}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="font-medium text-primary-700 hover:underline dark:text-primary-300"
          >
            choose
          </button>{' '}
          · up to 10 MB
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            aria-label="Choose files to attach"
            onChange={(event) => {
              if (event.target.files) send(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
      )}
    </section>
  );
});
