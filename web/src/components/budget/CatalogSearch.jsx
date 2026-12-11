// Campo de busca dentro das listas de "adicionar item" (menu do botão direito e "+ Novo equipamento").
// stopPropagation: sem ele o menu/select usa cada tecla para pular entre as opções e o texto não entra.
export function CatalogSearch({ value, onChange }) {
  return (
    <input
      type="search"
      autoFocus
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      placeholder="Buscar grupo ou categoria…"
      aria-label="Buscar grupo ou categoria"
      className="mx-1 mb-1 h-8 w-[calc(100%-0.5rem)] rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  )
}
