import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCategories } from '@/hooks/useCategories'
import { InfoHint } from '@/components/ui/info-hint'
import { CategoryFormDialog } from '@/components/categories/CategoryFormDialog'
import {
  createCategory, getGroups, getResources, getCategories,
  createGroup, deleteGroup, createResource, deleteResource,
} from '@/lib/api'
import { RESOLUTIONS, SENSORS } from '@/lib/coverage'
import { SizeFields } from './SizeFields'
import { dimsForm, boxForm, dimsPayload, boxPayload } from '@/lib/productSizes'

const emptyForm = { category: '', brand: '', model: '' }
const emptyCamera = { resolution: '', angle: '', focal: '', sensor: '', focalMax: '', angleMin: '' }
const cameraForm = (camera) => ({
  ...(camera ? Object.fromEntries(Object.keys(emptyCamera).map((k) => [k, camera[k] == null ? '' : String(camera[k]).replace(/"$/, '')])) : emptyCamera),
  approximate: camera?.approximate === true,
})

export function ProductFormDialog({ open, product, brands = [], initialValues, onOpenChange, onSubmit }) {
  const catalog = useCategories()
  const [form, setForm] = useState(emptyForm)
  const [camera, setCamera] = useState(emptyCamera)
  const [dims, setDims] = useState(() => dimsForm(null))
  const [box, setBox] = useState(() => boxForm(null))
  // Categorias marcadas como câmera (aba Categorias): só elas mostram os campos da ficha técnica.
  const [cameraCategories, setCameraCategories] = useState(() => new Set())
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Categoria criada aqui dentro (ver "+ Nova categoria" abaixo) — o catálogo de useCategories() só
  // busca uma vez no mount e não recarrega sozinho, então mescla localmente com o que já veio de lá
  // até a próxima vez que a página inteira recarregar.
  const [extraCategories, setExtraCategories] = useState([])
  const mergedCatalog = useMemo(() => {
    if (!extraCategories.length) return catalog
    const merged = catalog.map((g) => ({ group: g.group, items: [...g.items] }))
    for (const cat of extraCategories) {
      let bucket = merged.find((g) => g.group === cat.group)
      if (!bucket) { bucket = { group: cat.group, items: [] }; merged.push(bucket) }
      if (!bucket.items.some((i) => i.value === cat.value)) bucket.items.push({ value: cat.value, label: cat.label, icon: cat.icon })
    }
    return merged
  }, [catalog, extraCategories])

  // Estado do CategoryFormDialog aninhado (ver "+ Nova categoria") — carregado só quando ele abre,
  // não a cada abertura deste formulário de produto.
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false)
  const [groups, setGroups] = useState([])
  const [resources, setResources] = useState([])
  const [rawCategories, setRawCategories] = useState([])

  useEffect(() => {
    if (!categoryDialogOpen) return
    getGroups().then((data) => setGroups(data.groups || [])).catch(() => {})
    getResources().then((data) => setResources(data.resources || [])).catch(() => {})
    getCategories().then((data) => setRawCategories(data.categories || [])).catch(() => {})
  }, [categoryDialogOpen])

  async function handleCreateGroup(name) {
    const created = await createGroup(name)
    setGroups((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))
    return created
  }
  async function handleDeleteGroup(id) {
    await deleteGroup(id)
    setGroups((prev) => prev.filter((g) => g.id !== id))
  }
  async function handleCreateResource(data) {
    const created = await createResource(data)
    setResources((prev) => [...prev, created].sort((a, b) => a.key.localeCompare(b.key)))
    return created
  }
  async function handleDeleteResource(id) {
    await deleteResource(id)
    setResources((prev) => prev.filter((r) => r.id !== id))
  }

  // Categoria criada aqui já entra selecionada no produto que está sendo cadastrado — é pra isso
  // que o botão existe (evita sair da tela de validar orçamento pra cadastrar categoria à parte).
  async function handleCreateCategory(payload) {
    const created = await createCategory(payload)
    setExtraCategories((prev) => [...prev, created])
    setForm((f) => ({ ...f, category: created.value }))
    setCategoryDialogOpen(false)
  }

  useEffect(() => {
    if (open) {
      setForm(product ? { category: product.category, brand: product.brand, model: product.model } : { ...emptyForm, ...initialValues })
      setCamera(cameraForm(product?.camera))
      setDims(dimsForm(product?.dimensions))
      setBox(boxForm(product?.enclosure))
      setError('')
      getCategories().then((data) => setCameraCategories(new Set((data.categories || []).filter((c) => c.coverage === 'camera').map((c) => c.value)))).catch(() => {})
    }
  }, [open, product, initialValues])

  const isCamera = cameraCategories.has(form.category)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.category || !form.brand.trim() || !form.model.trim()) {
      setError('Preencha categoria, marca e modelo.')
      return
    }
    setSaving(true)
    setError('')
    try {
      // Câmera: ficha vazia = null (apaga a gravada); resto da validação é do servidor.
      const filled = Object.keys(emptyCamera).some((k) => camera[k] !== '')
      const sizes = { dimensions: dimsPayload(dims), enclosure: boxPayload(box) }
      await onSubmit(isCamera ? { ...form, ...sizes, camera: filled ? { ...camera, sensor: camera.sensor || null } : null } : { ...form, ...sizes })
    } catch (err) {
      setError(err.message || 'Erro ao salvar produto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{product ? 'Editar produto' : 'Novo produto'}</DialogTitle>
              <DialogDescription>
                Marca e modelo do produto real, associado a uma categoria do orçamento.
              </DialogDescription>
            </DialogHeader>

            <div className="mt-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <label className="text-sm font-medium">Categoria</label>
                  <button type="button" onClick={() => setCategoryDialogOpen(true)} className="text-xs text-primary hover:underline">
                    + Nova categoria
                  </button>
                </div>
                <Select value={form.category} onValueChange={(value) => setForm((f) => ({ ...f, category: value }))}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecione a categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    {mergedCatalog.map((group) => (
                      <SelectGroup key={group.group}>
                        <SelectLabel>{group.group}</SelectLabel>
                        {group.items.map((item) => (
                          <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <label className="text-sm font-medium">Marca</label>
                  <InfoHint>
                    Sugere as marcas já usadas em outros produtos cadastrados conforme você digita, mas
                    também aceita um nome novo — não precisa cadastrar a marca em outro lugar antes.
                    <br /><br />
                    <strong>Exemplo:</strong> se "Intelbras" já foi usada antes, digitar "Inte" já
                    sugere ela na lista — evita cadastrar "Intelbras" e "intelbras" como coisas diferentes.
                  </InfoHint>
                </div>
                <Input
                  value={form.brand}
                  onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                  placeholder="Ex: Intelbras, Hikvision"
                  list="product-brand-suggestions"
                />
                {/* datalist nativo: sugere marcas já usadas nos produtos cadastrados, sem travar o
                    texto livre — evita "Intelbras"/"intelbras" duplicados sem precisar de um cadastro
                    próprio de marca (não é um valor com identidade além do próprio nome). */}
                <datalist id="product-brand-suggestions">
                  {brands.map((brand) => (<option key={brand} value={brand} />))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium">Modelo</label>
                <Input
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                  placeholder="Ex: DS-7216K1-HQHIMS"
                />
              </div>

              {isCamera ? (
                <fieldset className="flex flex-col gap-3 rounded-lg border border-border p-3">
                  <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
                    Ficha técnica da câmera
                    <InfoHint>
                      Dados do datasheet. O mapa e o "Simular visão" usam estes valores; campo vazio é lido do nome
                      do modelo (ex.: "4MP", "2,8MM"). Sem ângulo, ele é calculado pela distância focal e pelo sensor.
                    </InfoHint>
                  </legend>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1.5 text-sm">
                      Resolução
                      <Select value={camera.resolution} onValueChange={(value) => setCamera((c) => ({ ...c, resolution: value }))}>
                        <SelectTrigger className="w-full"><SelectValue placeholder="Do nome" /></SelectTrigger>
                        <SelectContent>
                          {camera.resolution && !RESOLUTIONS.some(([w]) => String(w) === camera.resolution) ? <SelectItem value={camera.resolution}>{camera.resolution} px</SelectItem> : null}
                          {RESOLUTIONS.map(([width, text]) => <SelectItem key={width} value={String(width)}>{text}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      Sensor
                      <Select value={camera.sensor} onValueChange={(value) => setCamera((c) => ({ ...c, sensor: value }))}>
                        <SelectTrigger className="w-full"><SelectValue placeholder="Não informado" /></SelectTrigger>
                        <SelectContent>
                          {camera.sensor && !SENSORS.some(([name]) => name === `${camera.sensor}"`) ? <SelectItem value={camera.sensor}>{camera.sensor}"</SelectItem> : null}
                          {SENSORS.map(([name]) => <SelectItem key={name} value={name.replace(/"$/, '')}>{name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      Distância focal (mm)
                      <Input type="number" inputMode="decimal" step="0.1" min="0.5" value={camera.focal} onChange={(e) => setCamera((c) => ({ ...c, focal: e.target.value }))} placeholder="Ex: 2,8" />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      Ângulo horizontal (°)
                      <Input type="number" inputMode="decimal" step="0.1" min="10" value={camera.angle} onChange={(e) => setCamera((c) => ({ ...c, angle: e.target.value }))} placeholder="Ex: 101" />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      Focal máxima (mm)
                      <Input type="number" inputMode="decimal" step="0.1" min="0.5" value={camera.focalMax} onChange={(e) => setCamera((c) => ({ ...c, focalMax: e.target.value }))} placeholder="Só varifocal/PTZ" />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                      Ângulo na focal máxima (°)
                      <Input type="number" inputMode="decimal" step="0.1" min="0.5" value={camera.angleMin} onChange={(e) => setCamera((c) => ({ ...c, angleMin: e.target.value }))} placeholder="Ex: 34,3" />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={camera.approximate} onChange={(e) => setCamera((c) => ({ ...c, approximate: e.target.checked }))} className="size-4 accent-[var(--fg-primary)]" />
                    Olho de peixe, panorâmica ou multilente (simulação aproximada)
                  </label>
                </fieldset>
              ) : null}

              <SizeFields dims={dims} onDims={setDims} box={box} onBox={setBox} />

              {error ? <p className="text-sm text-destructive">{error}</p> : null}
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CategoryFormDialog
        open={categoryDialogOpen}
        category={null}
        groups={groups}
        categories={rawCategories}
        resources={resources}
        onOpenChange={setCategoryDialogOpen}
        onSubmit={handleCreateCategory}
        onCreateGroup={handleCreateGroup}
        onDeleteGroup={handleDeleteGroup}
        onCreateResource={handleCreateResource}
        onDeleteResource={handleDeleteResource}
      />
    </>
  )
}
