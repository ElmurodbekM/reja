import { X } from 'lucide-react'
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react'
import { useT } from '../i18n'
import { useBackdropClose } from '../lib/backdrop'

export const fieldCls =
  'w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13px] outline-none transition-[border-color,box-shadow] focus:border-focus focus:ring-3 focus:ring-focus/20'
export const labelCls = 'mb-1.5 block text-[12px] font-medium text-muted'

type Props = {
  title: string
  submitLabel: string
  busy?: boolean
  error?: string | null
  /** Resolve true to close the dialog after a successful submit. */
  onSubmit: () => Promise<boolean>
  onClose: () => void
  children: ReactNode
}

/**
 * Small modal form on a native <dialog> (focus trap and Escape for free): title, close button,
 * body, an alert line for errors, Cancel and a primary submit button. Mark the field that
 * should get initial focus with `data-autofocus`.
 */
export function FormDialog({ title, submitLabel, busy, error, onSubmit, onClose, children }: Props) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropClose(() => ref.current?.close())
  const titleId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d || d.open) return
    d.showModal()
    // showModal focuses the first control (the close button); React's autoFocus ran before it.
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await onSubmit()) ref.current?.close()
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      {...backdrop}
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-[14px] bg-card p-0 text-fg shadow-pop"
    >
      <form onSubmit={submit} className="p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 id={titleId} className="truncate text-[17px] font-semibold tracking-[-0.01em]">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label={t('common.close')}
            className="-mr-1.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-fg"
          >
            <X size={16} />
          </button>
        </div>
        {children}
        {error && (
          <p role="alert" className="mt-4 text-[12px] leading-snug text-danger">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="cursor-pointer rounded-lg px-3.5 py-2 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="cursor-pointer rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-fg transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-40"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
