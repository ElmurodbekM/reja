import { ArchiveRestore, Check, Download, LogOut, Monitor, Moon, Sun, Trash2, TriangleAlert, Upload, type LucideIcon } from 'lucide-react'
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api, ApiError } from '../api/client'
import { useAllProjects, useChangePassword, useImportData, useLabelMutations, useLabels, useLogout, useUpdateProject } from '../api/hooks'
import type { Label } from '../api/types'
import { FormDialog, fieldCls } from '../components/Dialog'
import { Popover } from '../components/Popover'
import { PROJECT_COLORS } from '../components/ProjectDialog'
import { setLang, useLang, useT, type Lang } from '../i18n'
import { localToday } from '../lib/dates'
import { projectIcon } from '../lib/projectIcons'
import { applyTheme, useThemeChoice, type ThemeChoice } from '../lib/theme'

/** The server's import body limit (internal/api/transfer.go maxImportBody). */
const MAX_IMPORT_BYTES = 50 << 20

const buttonCls =
  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-chip px-3 py-1.5 text-[12.5px] font-medium text-fg transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-40'

/** Error text for a failed request: the server's message for validation/conflict errors. */
function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && (err.status === 400 || err.status === 409) ? err.message : fallback
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="px-0.5 text-[13px] font-semibold">
        {title}
      </h2>
      {hint && <p className="mt-0.5 px-0.5 text-[12px] text-subtle">{hint}</p>}
      <div className="mt-2.5 divide-y divide-line/60 rounded-card bg-card shadow-row">{children}</div>
    </section>
  )
}

function Row({ label, hint, children }: { label: ReactNode; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px]">{label}</div>
        {hint && <p className="mt-0.5 text-[12px] text-subtle">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

type SegmentOption<T> = { value: T; label: string; icon?: LucideIcon }

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: SegmentOption<T>[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-chip p-[3px] text-[12px]">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 ${
              on ? 'bg-active font-semibold text-fg shadow-active' : 'text-muted hover:text-fg'
            }`}
          >
            {o.icon && <o.icon size={13} aria-hidden />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function AppearanceSection() {
  const t = useT()
  const theme = useThemeChoice()
  const lang = useLang()
  const themes: SegmentOption<ThemeChoice>[] = [
    { value: 'system', label: t('settings.themeSystem'), icon: Monitor },
    { value: 'light', label: t('settings.themeLight'), icon: Sun },
    { value: 'dark', label: t('settings.themeDark'), icon: Moon },
  ]
  // Language names are shown in their own language.
  const langs: SegmentOption<Lang>[] = [
    { value: 'en', label: 'English' },
    { value: 'ru', label: 'Русский' },
  ]
  return (
    <Section title={t('settings.appearance')}>
      <Row label={t('settings.theme')}>
        <Segmented label={t('settings.theme')} value={theme} options={themes} onChange={applyTheme} />
      </Row>
      <Row label={t('settings.language')}>
        <Segmented label={t('settings.language')} value={lang} options={langs} onChange={setLang} />
      </Row>
    </Section>
  )
}

function ColorButton({ label, color, onChange }: { label: Label; color: string; onChange: (hex: string) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t('settings.labelColor', { name: label.name })}
        onClick={() => setOpen(!open)}
        className="flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-hover"
      >
        <span className="size-3 rounded-full" style={{ background: color }} />
      </button>
      {open && (
        <Popover anchor={trigger} onClose={() => setOpen(false)} className="min-w-0!">
          <div role="radiogroup" aria-label={t('settings.labelColor', { name: label.name })} className="grid grid-cols-4 gap-1.5 p-1.5">
            {PROJECT_COLORS.map((c, i) => {
              const on = c.hex === color
              return (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(c.name)}
                  title={t(c.name)}
                  autoFocus={on || (i === 0 && !PROJECT_COLORS.some((x) => x.hex === color))}
                  onClick={() => {
                    setOpen(false)
                    trigger.current?.focus()
                    if (!on) onChange(c.hex)
                  }}
                  style={{ background: c.hex, boxShadow: on ? `0 0 0 2px var(--card), 0 0 0 4px ${c.hex}` : undefined }}
                  className="flex size-6 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-110"
                >
                  {on && <Check size={12} strokeWidth={3} className="text-white" aria-hidden />}
                </button>
              )
            })}
          </div>
        </Popover>
      )}
    </div>
  )
}

function LabelRow({ label, onDelete }: { label: Label; onDelete: () => void }) {
  const t = useT()
  const { update } = useLabelMutations()
  const [draft, setDraft] = useState(label.name)
  const [prev, setPrev] = useState(label.name)
  if (prev !== label.name) {
    setPrev(label.name)
    setDraft(label.name)
  }
  const cancelled = useRef(false)
  const fail = (err: unknown) => toast.error(errorText(err, t('app.error')))

  function save() {
    const name = draft.trim()
    if (cancelled.current) {
      cancelled.current = false
      return setDraft(label.name)
    }
    if (!name || name === label.name) return setDraft(label.name)
    update.mutateAsync({ id: label.id, name }).catch((err) => {
      setDraft(label.name)
      fail(err)
    })
  }

  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5">
      <ColorButton label={label} color={label.color} onChange={(color) => update.mutateAsync({ id: label.id, color }).catch(fail)} />
      <input
        value={draft}
        maxLength={50}
        aria-label={t('settings.renameLabel', { name: label.name })}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') {
            e.preventDefault()
            cancelled.current = true
            e.currentTarget.blur()
          }
        }}
        className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-2 text-[13px] outline-none transition-colors hover:bg-hover focus:bg-bg focus:ring-2 focus:ring-focus/25"
      />
      <button
        type="button"
        onClick={onDelete}
        aria-label={t('settings.deleteLabel', { name: label.name })}
        title={t('settings.deleteLabelTitle')}
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-subtle transition-colors hover:bg-hover hover:text-danger"
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
}

function LabelsSection() {
  const t = useT()
  const { data: labels } = useLabels()
  const { create, remove } = useLabelMutations()
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<Label | null>(null)
  const list = labels ?? []

  async function add(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    try {
      await create.mutateAsync({ name: n, color: PROJECT_COLORS[list.length % PROJECT_COLORS.length].hex })
      setName('')
    } catch (err) {
      toast.error(errorText(err, t('app.error')))
    }
  }

  return (
    <Section title={t('settings.labels')} hint={t('settings.labelsHint')}>
      {list.length === 0 && <p className="px-4 py-3 text-[12.5px] text-subtle">{t('settings.noLabels')}</p>}
      {list.map((l) => (
        <LabelRow key={l.id} label={l} onDelete={() => setDeleting(l)} />
      ))}
      <form onSubmit={add} className="flex items-center gap-2 px-4 py-2.5">
        <input
          value={name}
          maxLength={50}
          aria-label={t('settings.labelName')}
          placeholder={t('settings.labelName')}
          onChange={(e) => setName(e.target.value)}
          className={`${fieldCls} h-8 py-1`}
        />
        <button type="submit" disabled={!name.trim() || create.isPending} className={buttonCls}>
          {t('settings.addLabel')}
        </button>
      </form>
      {deleting && (
        <FormDialog
          title={t('settings.deleteLabelTitle')}
          submitLabel={t('panel.deleteConfirmButton')}
          busy={remove.isPending}
          onSubmit={() =>
            remove.mutateAsync(deleting.id).then(
              () => true,
              () => {
                toast.error(t('app.error'))
                return false
              },
            )
          }
          onClose={() => setDeleting(null)}
        >
          <p className="text-[13px] leading-relaxed text-muted">{t('settings.deleteLabelConfirm', { name: deleting.name })}</p>
        </FormDialog>
      )}
    </Section>
  )
}

function ArchivedSection() {
  const t = useT()
  const { data } = useAllProjects()
  const update = useUpdateProject()
  const archived = (data ?? []).filter((p) => p.archived)

  return (
    <Section title={t('settings.archived')}>
      {archived.length === 0 && <p className="px-4 py-3 text-[12.5px] text-subtle">{t('settings.noArchived')}</p>}
      {archived.map((p) => {
        const Icon = projectIcon(p.icon)
        return (
          <div key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <span
              className="flex size-7 shrink-0 items-center justify-center rounded-lg"
              style={{ background: `color-mix(in srgb, ${p.color} 14%, transparent)`, color: p.color }}
            >
              <Icon size={15} strokeWidth={2.25} aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px]">{p.name}</span>
            <span className="text-[11px] font-semibold tracking-[0.04em] text-subtle max-sm:hidden">{p.key}</span>
            <button
              type="button"
              aria-label={t('settings.unarchiveNamed', { name: p.name })}
              disabled={update.isPending}
              onClick={() =>
                update.mutateAsync({ id: p.id, archived: false }).then(
                  () => toast(t('settings.unarchived', { name: p.name })),
                  () => toast.error(t('app.error')),
                )
              }
              className={buttonCls}
            >
              <ArchiveRestore size={13} aria-hidden />
              {t('project.unarchive')}
            </button>
          </div>
        )
      })}
    </Section>
  )
}

function DataSection() {
  const t = useT()
  const fileInput = useRef<HTMLInputElement>(null)
  const importData = useImportData()
  const [exporting, setExporting] = useState(false)
  const [pending, setPending] = useState<{ name: string; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function exportData() {
    setExporting(true)
    try {
      const doc = await api<unknown>('GET', '/export')
      const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `reja-export-${localToday()}.json`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      toast.error(t('app.error'))
    } finally {
      setExporting(false)
    }
  }

  async function pick(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    if (file.size > MAX_IMPORT_BYTES) return void toast.error(t('settings.importTooLarge'))
    let text: string
    try {
      text = await file.text()
    } catch {
      return void toast.error(t('settings.importUnreadable'))
    }
    setError(null)
    setPending({ name: file.name, text })
  }

  async function confirmImport(): Promise<boolean> {
    if (!pending) return false
    let doc: unknown
    try {
      doc = JSON.parse(pending.text)
    } catch {
      setError(t('settings.importInvalid'))
      return false
    }
    try {
      await importData.mutateAsync(doc)
      toast.success(t('settings.imported'))
      return true
    } catch (err) {
      const tooLarge = err instanceof ApiError && (err.status === 413 || /too large/i.test(err.message))
      setError(tooLarge ? t('settings.importTooLarge') : errorText(err, t('app.error')))
      return false
    }
  }

  return (
    <Section title={t('settings.data')}>
      <Row label={t('settings.export')} hint={t('settings.exportHint')}>
        <button type="button" onClick={exportData} disabled={exporting} className={buttonCls}>
          <Download size={13} aria-hidden />
          {t('settings.export')}
        </button>
      </Row>
      <Row label={t('settings.import')} hint={t('settings.importHint')}>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          tabIndex={-1}
          aria-label={t('settings.importFile')}
          onChange={(e) => pick(e.target.files?.[0])}
          className="sr-only"
        />
        <button type="button" onClick={() => fileInput.current?.click()} className={buttonCls}>
          <Upload size={13} aria-hidden />
          {t('settings.import')}
        </button>
      </Row>
      {pending && (
        <FormDialog
          title={t('settings.importTitle')}
          submitLabel={t('settings.importButton')}
          busy={importData.isPending}
          error={error}
          onSubmit={confirmImport}
          onClose={() => setPending(null)}
        >
          <div className="flex gap-3 rounded-card bg-danger-bg px-3.5 py-3">
            <TriangleAlert size={16} className="mt-0.5 shrink-0 text-danger" aria-hidden />
            <p className="text-[13px] leading-relaxed text-danger">{t('settings.importWarning', { file: pending.name })}</p>
          </div>
        </FormDialog>
      )}
    </Section>
  )
}

function AccountSection() {
  const t = useT()
  const id = useId()
  const change = useChangePassword()
  const logout = useLogout()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError(t('auth.passwordTooShort'))
    try {
      await change.mutateAsync({ current, new: next })
      setCurrent('')
      setNext('')
      toast.success(t('settings.passwordChanged'))
    } catch (err) {
      const wrong = err instanceof ApiError && err.status === 400 && /current/i.test(err.message)
      setError(wrong ? t('settings.wrongCurrent') : errorText(err, t('app.error')))
    }
  }

  return (
    <Section title={t('settings.account')}>
      <form onSubmit={submit} className="px-4 py-3">
        <div className="text-[13px]">{t('settings.changePassword')}</div>
        <div className="mt-2.5 flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1">
            <label htmlFor={`${id}-current`} className="mb-1 block text-[11.5px] text-subtle">
              {t('settings.currentPassword')}
            </label>
            <input
              id={`${id}-current`}
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={`${fieldCls} h-8 py-1`}
            />
          </div>
          <div className="min-w-40 flex-1">
            <label htmlFor={`${id}-new`} className="mb-1 block text-[11.5px] text-subtle">
              {t('settings.newPassword')}
            </label>
            <input
              id={`${id}-new`}
              type="password"
              autoComplete="new-password"
              required
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={`${fieldCls} h-8 py-1`}
            />
          </div>
          <button type="submit" disabled={change.isPending || !current || !next} className={`${buttonCls} h-8`}>
            {t('common.save')}
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[12px] text-danger">
            {error}
          </p>
        )}
      </form>
      <Row label={t('settings.logout')} hint={t('settings.logoutHint')}>
        <button
          type="button"
          disabled={logout.isPending}
          onClick={() => logout.mutateAsync().catch(() => toast.error(t('app.error')))}
          className={buttonCls}
        >
          <LogOut size={13} aria-hidden />
          {t('settings.logout')}
        </button>
      </Row>
    </Section>
  )
}

/** Settings: appearance, labels, archived projects, export / import, password and logout. */
export default function Settings() {
  const t = useT()
  return (
    <main className="mx-auto w-full max-w-[720px] px-4 pt-6 pb-20 sm:px-8 md:pt-10">
      <h1 className="text-[22px] font-bold tracking-[-0.02em]">{t('nav.settings')}</h1>
      <div className="mt-7 flex flex-col gap-8">
        <AppearanceSection />
        <LabelsSection />
        <ArchivedSection />
        <DataSection />
        <AccountSection />
      </div>
    </main>
  )
}
