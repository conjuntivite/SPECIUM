import { useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faFilter } from '@fortawesome/free-solid-svg-icons'

// Filtro de grupos dos menus "adicionar item" (botão direito e "+ Novo equipamento" do container).
// Nada marcado = todos os grupos.
export function GroupFilter({ groups, selected, onChange }) {
  const [open, setOpen] = useState(false)
  const toggle = (group) => onChange(selected.includes(group) ? selected.filter((g) => g !== group) : [...selected, group])
  return (
    <div className="flex flex-col items-end gap-1 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium backdrop-blur ${selected.length ? 'border-foreground bg-card' : 'border-border bg-card/90'}`}
      >
        <FontAwesomeIcon icon={faFilter} className="size-3" />
        {selected.length ? `Grupos (${selected.length})` : 'Grupos: todos'}
      </button>
      {open ? (
        <div className="flex max-h-[60vh] w-60 flex-col gap-0.5 overflow-y-auto rounded-lg border border-border bg-card p-2 shadow-sm">
          <p className="mb-1 text-muted-foreground">Mostrar no "adicionar item" só os grupos marcados.</p>
          {groups.map((group) => (
            <label key={group} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-accent">
              <input type="checkbox" checked={selected.includes(group)} onChange={() => toggle(group)} className="size-3.5 accent-[var(--fg-primary)]" />
              {group}
            </label>
          ))}
          {selected.length ? (
            <button type="button" onClick={() => onChange([])} className="mt-1 self-start rounded px-1 py-0.5 text-muted-foreground hover:underline">
              Mostrar todos
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
