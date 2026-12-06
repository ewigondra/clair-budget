# Clair Budget

Export du code source de la version avec calendrier prévisionnel.

## Fichiers

- `dist/index.html` contient l’interface et la logique du budget.
- `worker/index.mjs` sert l’application et l’API de synchronisation.
- `worker/client.js` synchronise les données du compte.
- `dist/statement.mjs` lit les opérations des relevés PDF avec PDF.js.
- `drizzle/` contient le schéma SQLite de la base D1, sans données.
- `scripts/build.py` assemble le Worker et ses ressources.

## Construire et déployer

1. Décompresser l’archive.
2. Pour un déploiement sur ChatGPT Sites, créer un nouveau Site et renseigner son identifiant `project_id` dans `.openai/hosting.json`. Le binding de base de données s’appelle `DB`.
3. Lancer `python3 scripts/build.py` depuis la racine. Le résultat est `dist/server/index.js`.
4. Déployer le Worker avec le schéma de `drizzle/` et l’authentification de ChatGPT Sites.

La synchronisation nécessite le serveur, une base D1 et l’identité fournie par l’hébergement. Le HTML seul ne suffit pas pour reproduire le site synchronisé. Sur un autre hébergement, l’intégration d’identité doit être adaptée au fournisseur avant de publier.
