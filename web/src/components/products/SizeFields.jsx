import { Input } from '@/components/ui/input'
import { InfoHint } from '@/components/ui/info-hint'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MOUNT_LABELS } from '@/lib/productSizes'

function NumberField({ label, value, onChange, placeholder }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {label}
      <Input type="number" inputMode="decimal" min="1" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  )
}

export function SizeFields({ dims, onDims, box, onBox }) {
  const setDims = (k) => (v) => onDims({ ...dims, [k]: v })
  const setBox = (k) => (v) => onBox({ ...box, [k]: v })
  return (
    <>
      <fieldset className="flex flex-col gap-3 rounded-lg border border-border p-3">
        <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
          Dimensões (mm)
          <InfoHint>Usadas na montagem do rack/quadro no mapa. Vazio = medida padrão estimada pelo nome do equipamento.</InfoHint>
        </legend>
        <div className="grid grid-cols-3 gap-3">
          <NumberField label="Largura" value={dims.width} onChange={setDims('width')} placeholder="Ex: 158" />
          <NumberField label="Altura" value={dims.height} onChange={setDims('height')} placeholder="Ex: 27" />
          <NumberField label="Profundidade" value={dims.depth} onChange={setDims('depth')} placeholder="Ex: 100" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm">
            Fixação
            <Select value={dims.mount} onValueChange={setDims('mount')}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>
                {Object.entries(MOUNT_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          {dims.mount === 'rail19' ? <NumberField label="Ocupa (U)" value={dims.units} onChange={setDims('units')} placeholder="Ex: 1" /> : null}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-lg border border-border p-3">
        <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
          Caixa
          <InfoHint>Marque se este produto é um rack (escolhido por U) ou um quadro de comando (escolhido por mm internos).</InfoHint>
        </legend>
        <Select value={box.kind} onValueChange={setBox('kind')}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Não é caixa</SelectItem>
            <SelectItem value="rack">Rack (U)</SelectItem>
            <SelectItem value="panel">Quadro de comando (mm)</SelectItem>
          </SelectContent>
        </Select>
        {box.kind === 'rack' ? (
          <div className="grid grid-cols-3 gap-3">
            <NumberField label="Tamanho (U)" value={box.units} onChange={setBox('units')} placeholder="Ex: 8" />
            <NumberField label="Profundidade útil" value={box.depth} onChange={setBox('depth')} placeholder="Ex: 450" />
            <NumberField label="Largura útil" value={box.width} onChange={setBox('width')} placeholder="Padrão 430" />
          </div>
        ) : null}
        {box.kind === 'panel' ? (
          <div className="grid grid-cols-3 gap-3">
            <NumberField label="Largura interna" value={box.width} onChange={setBox('width')} placeholder="Ex: 500" />
            <NumberField label="Altura interna" value={box.height} onChange={setBox('height')} placeholder="Ex: 700" />
            <NumberField label="Profundidade" value={box.depth} onChange={setBox('depth')} placeholder="Ex: 200" />
          </div>
        ) : null}
      </fieldset>
    </>
  )
}
