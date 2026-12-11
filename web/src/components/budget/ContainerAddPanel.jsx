import { useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronDown } from '@fortawesome/free-solid-svg-icons'
import { searchCatalog } from '@/lib/budgetItems'
import { CatalogSearch } from './CatalogSearch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// Vive só dentro do rodapé de um container aberto (FlowNode) — dois seletores de "ação" (escolher
// já dispara, não fica com valor selecionado): categoria nova direto pro container, ou um item solto
// do canvas que já existia antes de virar container.
export function ContainerAddPanel({ containerId, catalog, looseItems, onAddCategory, onMoveToContainer }) {
  const [query, setQuery] = useState('')
  const results = searchCatalog(catalog, query)

  return (
    <div className="nodrag flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
      {/* DropdownMenu e não Select: o Select puxa o foco pras opções e o campo de busca não recebe o texto. */}
      <DropdownMenu.Root onOpenChange={(open) => { if (!open) setQuery('') }}>
        <DropdownMenu.Trigger className="flex h-8 w-full items-center justify-between rounded-md border border-input bg-bg-elevated px-3 text-sm text-muted-foreground outline-none hover:border-fg-secondary focus-visible:border-fg-primary">
          + Novo equipamento
          <FontAwesomeIcon icon={faChevronDown} className="size-4" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" className="z-50 max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] w-64 overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10">
            <CatalogSearch value={query} onChange={setQuery} />
            {!results.length ? <p className="px-2 py-1.5 text-sm text-muted-foreground">Nada encontrado.</p> : null}
            {results.map((group) => (
              <DropdownMenu.Group key={group.group}>
                <DropdownMenu.Label className="px-1.5 py-1 text-xs font-medium text-muted-foreground">{group.group}</DropdownMenu.Label>
                {group.items.map((item) => (
                  <DropdownMenu.Item key={item.value} onSelect={() => onAddCategory(containerId, item)} className="cursor-default rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground">
                    {item.label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Group>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {looseItems.length ? (
        <Select value="" onValueChange={(value) => onMoveToContainer(Number(value), containerId)}>
          <SelectTrigger size="sm" className="w-full">
            <SelectValue placeholder="Mover item existente" />
          </SelectTrigger>
          <SelectContent>
            {looseItems.map((item) => (
              <SelectItem key={item.id} value={String(item.id)}>{item.title}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  )
}
