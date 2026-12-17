// src/pages/public/TermsPage.tsx — Vanessa Tourisme (conditions d’utilisation et de vente)
import { Link } from 'react-router-dom'

import { LegalPage, LegalSection } from '@/components/layout/LegalPage'
import { ROUTES } from '@/config/constants'

export default function TermsPage() {
  return (
    <LegalPage
      title="Conditions d’utilisation et de vente"
      updatedAt="décembre 2026"
      intro="Ces conditions encadrent l’utilisation de Vanessa Tourisme, éditée par ASILLIA (Cotonou, Bénin). En créant un compte ou en effectuant un achat, vous les acceptez."
    >
      <LegalSection title="1. Le service">
        <p>
          Vanessa Tourisme informe sur les sites touristiques du Bénin (accès, possibilité de visite guidée,
          informations pratiques) et met à disposition Vanessa, une assistante virtuelle qui conseille et
          accompagne pendant le séjour. La consultation des sites ne nécessite pas de compte ; discuter avec
          Vanessa, acheter ou réserver un agent nécessite de se connecter.
        </p>
        <p>
          La plateforme ne vend pas d’entrée aux sites et ne gère pas leurs réservations : les informations
          de visite sont données à titre indicatif et doivent être confirmées auprès du site ou de son
          gestionnaire.
        </p>
      </LegalSection>

      <LegalSection title="2. Votre compte">
        <p>
          Votre compte est commun à Vanessa et à Vanessa Tourisme. Votre adresse email doit être vérifiée.
          Vous vous engagez à fournir des informations exactes et à garder votre mot de passe confidentiel.
        </p>
      </LegalSection>

      <LegalSection title="3. Utilisation de Vanessa et crédits">
        <p>
          Un quota gratuit est offert à la première utilisation. Ensuite, l’usage de Vanessa se paie en
          crédits : packs ponctuels ou abonnement mensuel. Les tarifs et le volume de crédits de chaque offre
          sont affichés avant le paiement ; votre solde restant est visible en pourcentage dans votre espace.
        </p>
        <p>
          Un abonnement mensuel est un forfait de 30 jours payé en une fois : il n’est pas renouvelé
          automatiquement, vous le rachetez si vous le souhaitez.
        </p>
      </LegalSection>

      <LegalSection title="4. Agents de visite">
        <p>
          Pour les sites sans visite guidée ou sans organisme gestionnaire, vous pouvez réserver un agent de
          visite pour une ou plusieurs journées. Le tarif journalier est affiché avant le paiement. Le
          paiement en ligne sert à réserver l’agent ; la réservation est confirmée une fois le paiement
          validé. ASILLIA fournit la plateforme et n’est pas l’employeur de l’agent.
        </p>
      </LegalSection>

      <LegalSection title="5. Paiement">
        <p>
          Les paiements (Mobile Money, cartes) sont traités par le prestataire FedaPay. ASILLIA ne conserve
          aucun numéro de carte ni code secret. Les prix sont en francs CFA (XOF), toutes taxes comprises.
          Une commande n’est validée que lorsque FedaPay confirme le paiement.
        </p>
      </LegalSection>

      <LegalSection title="6. Annulation et remboursement">
        <p>
          Les règles de remboursement sont détaillées sur la page{' '}
          <Link to={ROUTES.refund} className="font-semibold text-primary-700 hover:underline">
            Politique de remboursement
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="7. Vanessa, l’assistante virtuelle">
        <p>
          Vanessa fournit des conseils et des informations à titre indicatif. Elle peut se tromper et ne
          remplace ni un professionnel de santé, ni un conseil juridique, ni les consignes des autorités.
          Vérifiez les informations importantes (horaires, tarifs, formalités) auprès des sources officielles.
        </p>
        <p>
          <strong>En cas d’urgence, appelez directement les secours</strong> (SAMU 112, pompiers 118, police
          117) : ne comptez pas sur l’assistante virtuelle.
        </p>
      </LegalSection>

      <LegalSection title="8. Comportement attendu">
        <p>
          Vous vous engagez à ne pas détourner le service (usurpation d’identité, fraude au paiement,
          tentative d’accès non autorisé, usage abusif de l’assistante). Un compte peut être suspendu en cas
          de manquement.
        </p>
      </LegalSection>

      <LegalSection title="9. Responsabilité">
        <p>
          ASILLIA s’efforce d’assurer la disponibilité et l’exactitude du service, sans pouvoir garantir
          l’absence d’interruption ou d’erreur. Les visites et les sites relèvent de leurs gestionnaires ; la
          prestation d’un agent relève de l’agent.
        </p>
      </LegalSection>

      <LegalSection title="10. Propriété intellectuelle">
        <p>
          Les contenus du site (textes, visuels, marque, logiciel) sont protégés. Vous conservez vos droits
          sur les contenus que vous publiez et nous autorisez à les afficher sur la plateforme.
        </p>
      </LegalSection>

      <LegalSection title="11. Données personnelles">
        <p>
          Le traitement de vos données est décrit dans notre{' '}
          <Link to={ROUTES.privacy} className="font-semibold text-primary-700 hover:underline">
            politique de confidentialité
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="12. Évolution et droit applicable">
        <p>
          Ces conditions peuvent évoluer ; la date de mise à jour figure en haut de cette page. Elles sont
          soumises au droit béninois. En cas de litige, une solution amiable est recherchée avant toute action
          devant les juridictions compétentes de Cotonou.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
