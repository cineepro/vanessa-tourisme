// src/components/agency/CreateAgencyModal.tsx — Vanessa Tourisme
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { getErrorMessage } from '@/lib/appwrite'
import { createAgency } from '@/services/agency-admin.service'
import { toast } from '@/store/ui.store'

interface CreateAgencyModalProps {
  open: boolean
  onClose: () => void
  onCreated: (agencyId: string) => void
}

const EMPTY = { name: '', city: '', email: '', phone: '', ownerEmail: '' }

export function CreateAgencyModal({ open, onClose, onCreated }: CreateAgencyModalProps) {
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: event.target.value })),
  })

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (form.name.trim().length < 2) return setError('Entrez le nom de l’agence.')
    if (!form.ownerEmail.trim()) return setError('Entrez l’email du responsable.')

    setSaving(true)
    try {
      const agency = await createAgency(form)
      toast.success('Agence créée', agency.name)
      setForm(EMPTY)
      onCreated(agency.$id)
      onClose()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nouvelle agence" closeOnOverlay={false}>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input label="Nom de l’agence *" maxLength={128} {...field('name')} />
        <Input label="Ville" maxLength={100} {...field('city')} />
        <Input label="Email de l’agence" type="email" {...field('email')} />
        <Input label="Téléphone" type="tel" {...field('phone')} />
        <Input
          label="Email du responsable *"
          type="email"
          hint="La personne doit déjà avoir un compte confirmé sur le site."
          {...field('ownerEmail')}
        />
        {error && (
          <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">
            {error}
          </p>
        )}
        <Button type="submit" fullWidth isLoading={saving}>
          Créer l’agence
        </Button>
      </form>
    </Modal>
  )
}
