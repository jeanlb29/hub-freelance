# Reprise des données du prototype

Les modifications faites dans le prototype (factures ajoutées ou modifiées, déclarations,
réglages, agenda) sont dans la base de l'artifact. Claude les exporte en `seed.json`
(collections factures, declarations, reglages, agenda, agenda_noms, evenements), puis :

    node scripts/seed-to-sql.mjs seed.json > seed.sql
    npx wrangler d1 execute hub-freelance --remote --file=seed.sql
