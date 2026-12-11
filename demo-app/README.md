# demo-app — l'application observée

`billing-api`, une application volontairement cassable. C'est elle que l'Incident Agent diagnostique.

**Pourquoi elle existe** (revue critique, R3) : sans application à observer, l'agent n'a rien de réel à diagnostiquer et la démo n'est pas reproductible (NF06). Elle fait partie des livrables de P2.

## Routes

| Route | Effet |
|---|---|
| `GET /up` | santé de l'app (reste OK même quand le worker est mort — comme dans le scénario INC-1042) |
| `GET /status` | état du worker + compteurs de la file |
| `GET /logs?limit=200&windowMinutes=5` | lignes de log récentes (ring buffer) — consommé par l'outil `read_logs` |
| `POST /chaos/deploy` | déploie la v2.42… qui tue le worker 400 ms plus tard |
| `POST /chaos/kill-worker` | tue le worker immédiatement |
| `POST /chaos/reset` | worker ressuscité, file vidée, logs purgés |

Zéro dépendance : `node index.mjs`.
