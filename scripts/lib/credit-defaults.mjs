// Réglages par défaut des crédits (copie de functions/tour-chat/src/credits.js). Modifiables ensuite dans la console.
export const settings = {
  freeTokens: 30000,
  minTokensPerMessage: 800,
  apiCostPer1kIn: 0,
  apiCostPer1kOut: 0,
  plans: [
    { id: 'pack-decouverte', type: 'pack', name: 'Pack Découverte', description: 'Pour quelques jours de voyage.', price: 1000, tokens: 60000, days: 0, active: true },
    { id: 'pack-voyage', type: 'pack', name: 'Pack Voyage', description: 'Pour un séjour complet.', price: 2500, tokens: 180000, days: 0, active: true },
    { id: 'abonnement-mensuel', type: 'monthly', name: 'Abonnement mensuel', description: 'Vanessa avec vous tout le mois.', price: 5000, tokens: 500000, days: 30, active: true },
  ],
}
