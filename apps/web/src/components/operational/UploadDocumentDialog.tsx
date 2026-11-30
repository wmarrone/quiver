import { contractTypeName, licenseTypeName } from '@/components/operational/catalogTypeName'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { DocumentDropSurface } from '@/components/operational/DocumentDropSurface'
import {
  DOCUMENT_FILE_ACCEPT,
  documentDropHint,
  documentFileRejection,
  singleDroppedFile,
} from '@/components/operational/documentFileSelect'
import { DocumentUploadRejected, useUploadDocumentMutation } from '@/hooks/useDocuments'
import { useSessionQuery } from '@/hooks/useSession'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { useVendorsList } from '@/hooks/useVendors'
import { pickShell } from '@/shells/pickShell'
import type { DocumentHostTypeKey, DocumentTypeKey, EquipmentResponse } from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  DOCUMENT_HOST_TYPES,
  DOCUMENT_TYPES,
  documentMaxSizeLabel,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

type HostOption = { slug: string; label: string }

function equipmentLabel(e: EquipmentResponse): string {
  const typeName =
    e.category === 'audiology'
      ? (AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
      : (BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  const name = parts.length > 0 ? parts.join(' ') : typeName
  return e.serialNumber != null && e.serialNumber.length > 0 ? `${name} (${e.serialNumber})` : name
}

function hostTypeLabel(hostType: DocumentHostTypeKey, practiceContext: boolean): string {
  if (hostType === 'org') return practiceContext ? 'Practice' : 'Organization'
  return DOCUMENT_HOST_TYPES.find((t) => t.key === hostType)?.name ?? hostType
}

type UploadDocumentDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function UploadDocumentDialog({ open, onOpenChange }: UploadDocumentDialogProps) {
  const { data: session } = useSessionQuery()
  const principal = session?.principal
  const practiceContext =
    principal != null && pickShell(principal, session?.impersonation ?? null) === 'practice'
  const currentOrgSlug = principal?.orgSlug ?? ''

  const uploadMut = useUploadDocumentMutation()
  const practicesQuery = useOpsScopePracticesQuery(open && !practiceContext)
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const equipmentQuery = useEquipmentList({ includeDeactivated: false })
  const contractsQuery = useVendorContractsList({ includeDeactivated: false })
  const licensesQuery = useOpsLicensesList({ includeDeactivated: false })
  const vendorsQuery = useVendorsList({ includeDeactivated: true })

  const [hostType, setHostType] = useState<DocumentHostTypeKey>('org')
  const [hostSlug, setHostSlug] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [documentType, setDocumentType] = useState<DocumentTypeKey>('other')
  const [notes, setNotes] = useState('')

  const showHostPicker = !(practiceContext && hostType === 'org')

  const vendorNameBySlug = useMemo(() => {
    const map = new Map<string, string>()
    for (const v of vendorsQuery.data ?? []) {
      map.set(v.slug, v.name)
    }
    return map
  }, [vendorsQuery.data])

  const hostOptions = useMemo((): HostOption[] => {
    switch (hostType) {
      case 'org':
        if (practiceContext) {
          return []
        }
        return (practicesQuery.data?.practices ?? []).map((p) => ({
          slug: p.orgSlug,
          label: p.name,
        }))
      case 'location':
        return (locationsQuery.data ?? []).map((l) => ({ slug: l.slug, label: l.name }))
      case 'equipment':
        return (equipmentQuery.data ?? []).map((e) => ({
          slug: e.slug,
          label: equipmentLabel(e),
        }))
      case 'vendor_contract':
        return (contractsQuery.data ?? []).map((c) => {
          const typeName = contractTypeName(c.contractType, c.contractTypeUnknown)
          const vendor = vendorNameBySlug.get(c.vendorSlug) ?? c.vendorSlug
          return { slug: c.slug, label: `${typeName} — ${vendor}` }
        })
      case 'ops_license':
        return (licensesQuery.data ?? []).map((l) => {
          const typeName = licenseTypeName(l.licenseType, l.licenseTypeUnknown)
          return { slug: l.slug, label: `${typeName} — ${l.licenseNumber}` }
        })
      default:
        return []
    }
  }, [
    hostType,
    practiceContext,
    practicesQuery.data?.practices,
    locationsQuery.data,
    equipmentQuery.data,
    contractsQuery.data,
    licensesQuery.data,
    vendorNameBySlug,
  ])

  useEffect(() => {
    if (!open) return
    if (practiceContext && hostType === 'org') {
      setHostSlug(currentOrgSlug)
      return
    }
    if (hostOptions.length === 1) {
      setHostSlug(hostOptions[0]!.slug)
      return
    }
    if (hostSlug !== '' && hostOptions.some((o) => o.slug === hostSlug)) return
    setHostSlug('')
  }, [open, hostOptions, hostSlug, practiceContext, hostType, currentOrgSlug])

  function resetForm() {
    setHostType('org')
    setHostSlug(practiceContext ? currentOrgSlug : '')
    setFile(null)
    setTitle('')
    setDocumentType('other')
    setNotes('')
  }

  async function onUpload() {
    if (file == null) {
      toast.error('Choose a file.')
      return
    }
    const resolvedHostSlug = practiceContext && hostType === 'org' ? currentOrgSlug : hostSlug
    if (resolvedHostSlug.length === 0) {
      toast.error('Choose what this document is associated with.')
      return
    }
    const rejection = documentFileRejection(file)
    if (rejection != null) {
      toast.error(rejection)
      return
    }
    const effectiveTitle = title.trim().length > 0 ? title.trim() : file.name
    try {
      await uploadMut.mutateAsync({
        body: {
          hostType,
          hostSlug: resolvedHostSlug,
          documentType,
          title: effectiveTitle,
          notes: notes.trim().length > 0 ? notes.trim() : null,
        },
        file,
      })
      toast.success('Document uploaded.')
      onOpenChange(false)
      resetForm()
    } catch (err) {
      toast.error(
        err instanceof DocumentUploadRejected ? err.message : 'Could not upload document.',
      )
    }
  }

  function onDropped(files: File[]) {
    const picked = singleDroppedFile(files)
    if (picked == null) return
    if (!picked.ok) {
      toast.error(picked.message)
      return
    }
    setFile(picked.file)
    if (title.trim().length === 0) {
      setTitle(picked.file.name.replace(/\.[^.]+$/, ''))
    }
  }

  const resolvedHostSlug = practiceContext && hostType === 'org' ? currentOrgSlug : hostSlug

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) resetForm()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add document</DialogTitle>
          <DialogDescription>
            PDF, Word, JPEG, or PNG. Max {documentMaxSizeLabel()}. Choose what the file is
            associated with.
            {documentDropHint('one')}
          </DialogDescription>
        </DialogHeader>
        <DocumentDropSurface
          disabled={uploadMut.isPending}
          className="grid gap-4 py-2"
          onFiles={onDropped}
        >
          <div className="grid gap-2">
            <Label htmlFor="org-doc-host-type">Associated with</Label>
            <Select
              value={hostType}
              onValueChange={(v) => {
                setHostType(v as DocumentHostTypeKey)
                setHostSlug('')
              }}
            >
              <SelectTrigger id="org-doc-host-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOCUMENT_HOST_TYPES.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {hostTypeLabel(t.key, practiceContext)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {showHostPicker ? (
            <div className="grid gap-2">
              <Label htmlFor="org-doc-host">{hostTypeLabel(hostType, practiceContext)}</Label>
              <Select value={hostSlug === '' ? undefined : hostSlug} onValueChange={setHostSlug}>
                <SelectTrigger id="org-doc-host">
                  <SelectValue
                    placeholder={hostOptions.length === 0 ? 'No options available' : 'Select…'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {hostOptions.map((o) => (
                    <SelectItem key={o.slug} value={o.slug}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="grid gap-2">
            <Label htmlFor="org-doc-file">File</Label>
            <Input
              id="org-doc-file"
              type="file"
              accept={DOCUMENT_FILE_ACCEPT}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null
                setFile(f)
                if (f != null && title.trim().length === 0) {
                  setTitle(f.name.replace(/\.[^.]+$/, ''))
                }
              }}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="org-doc-title">Title</Label>
            <Input id="org-doc-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="org-doc-type">Document type</Label>
            <Select
              value={documentType}
              onValueChange={(v) => setDocumentType(v as DocumentTypeKey)}
            >
              <SelectTrigger id="org-doc-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOCUMENT_TYPES.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="org-doc-notes">Notes</Label>
            <Textarea
              id="org-doc-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>
        </DocumentDropSurface>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={uploadMut.isPending || file == null || resolvedHostSlug.length === 0}
            onClick={() => void onUpload()}
          >
            {uploadMut.isPending ? 'Uploading…' : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
