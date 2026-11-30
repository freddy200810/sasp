# Portail SASP DOA — Drug Observation Agency

Application complète et indépendante pour la gestion opérationnelle et administrative de la **DOA (Drug Observation Agency)** du San Andreas State Police.

## Fonctionnalités principales

- **Tableau de bord personnalisable** : indicateurs en temps réel (agents, effectif en service, indicateurs, avis de recherche actifs, saisies, dossiers d'enquête), annonces internes, raccourcis et prise/fin de service.
- **Annuaire, Gestion des agents & Heures de service** : ajout et gestion complète des agents DOA (nom de code, matricule, grade SASP, fonction DOA, photo, statut), pointage des vacations et classement.
- **Formations, Tenues & Véhicules DOA** : bibliothèque de formations avec visionneuse Canva/Google Docs, catalogue des tenues réglementaires et parc véhicules avec habilitations.
- **Recrutement & Candidatures** : espace public de présentation et dépôt de candidature, éditeur dynamique du formulaire et dossier d'évaluation complet (note /20, historique, intégration directe).
- **Règlement DOA** : chapitres, catégories, sous-sections/articles, lecteur Canva / Google Docs et historique des modifications.
- **Carte interactive haute précision** : zoom jusqu'à x100, coordonnées à 4 décimales, catégories et icônes personnalisables, galeries photo.
- **Registres opérationnels complets** :
  - Registre des indicateurs (fiabilité /5, agent référent, arrangements, historique, export PDF).
  - Registre des avis de recherche (statuts Actif / En cours / Clôturé, dangerosité, véhicule, export PDF).
  - Registre des saisies (éléments et quantités multi-lignes, photos, liaison dossier, export PDF).
  - Dossiers d'enquête centralisés (chronologie, comptes rendus, liaisons indicateurs/saisies/avis, niveaux de confidentialité et permissions par agent, export PDF).
- **Documents & Modèles PDF (Discord Ready)** : personnalisation complète des modèles PDF par la supervision et téléchargement direct en `.pdf`.
- **Personnalisation totale sans code** : titres, textes, rubriques du menu, catégories, statuts, recrutement, champs personnalisés des formulaires, colonnes des tableaux et affichage du tableau de bord.
- **Administration & Sauvegardes** : comptes et permissions séparés du grade SASP, historique immuable, sauvegardes SQLite et restauration.

## Installation & Démarrage autonome

```bash
npm install
npm run dev
```

Pour la production :

```bash
npm run build
npm start
```

Par défaut, la base de données SQLite est créée dans `data/doa.db`, les fichiers téléversés dans `data/uploads/` et les sauvegardes dans `data/backups/`.
