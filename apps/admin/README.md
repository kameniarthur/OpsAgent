# apps/admin — arrive en P3

Dashboard **Next.js 15 + Tailwind 4 + shadcn/ui** : runs, approbations, évaluations, coûts.

Règle S10 du cadrage : l'UI et le runtime agent ne partagent jamais le même process.
Cette app **consomme** l'API Fastify (`apps/agent-core`) — elle ne l'héberge pas.

Chaque écran répond à une question précise : *que fait l'agent ? que dois-je approuver ? s'est-il amélioré ?*
Un écran sans question ne sera pas construit.
