// src/pages/public/RefundPage.tsx — Vanessa Tourisme
import { LegalPage, LegalSection } from '@/components/layout/LegalPage'

export default function RefundPage() {
  return (
    <LegalPage
      title="Politique de remboursement"
      updatedAt="décembre 2026"
      intro="Voici dans quels cas un paiement effectué sur Vanessa Tourisme est remboursé."
    >
      <LegalSection title="1. Crédits Vanessa (packs et abonnement)">
        <p>
          Les crédits sont des services numériques disponibles immédiatement après le paiement. Ils ne sont
          pas remboursables une fois ajoutés à votre solde.
        </p>
        <p>
          Si vous avez payé et que vos crédits n’ont pas été ajoutés (erreur technique, double paiement),
          contactez-nous : nous régularisons en ajoutant les crédits ou en remboursant le paiement.
        </p>
      </LegalSection>

      <LegalSection title="2. Réservation d’un agent de visite">
        <p>
          Si l’agent n’est finalement pas disponible ou si la réservation est annulée par ASILLIA (par
          exemple un conflit de dates détecté après le paiement), vous êtes remboursé intégralement.
        </p>
        <p>
          Si vous annulez vous-même, contactez-nous le plus tôt possible : le remboursement est étudié selon
          le délai restant avant la date de la mission.
        </p>
      </LegalSection>

      <LegalSection title="3. Comment se fait le remboursement">
        <p>
          Les remboursements sont traités manuellement, vers le moyen de paiement utilisé (Mobile Money ou
          carte) via FedaPay, en général sous quelques jours ouvrés. Vous êtes informé dans votre espace et
          par notification.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
