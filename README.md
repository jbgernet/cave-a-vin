# Ma cave à vin

Webapp d'inventaire de vin reliée au Google Sheet « Cave à vin – Inventaire ».
Lieux propres à chaque cave, carte des régions, recherche, filtres, tri,
quantités, bouton « Bu » avec note sur 20 et archives.

**Tu veux l'utiliser pour ta propre cave ?** Suis le [guide pas à pas](https://jbgernet.github.io/cave-a-vin/guide.html).
Tes vins restent dans ton Google Sheet, séparés de toute autre cave.

Le même code tourne à deux endroits :

| | Version GitHub (ce site) | Version Claude (artifact) |
|---|---|---|
| Accès au Sheet | script Google Apps Script gratuit | connecteur Google Sheets de Claude |
| Ajout par photo | ouvre la version Claude | Claude lit 1 à 3 photos |
| Coût | gratuit | inclus dans l'abonnement Claude |

## Fichiers

- `index.html`, `style.css`, `app.js` : l'app.
- `guide.html` : le guide à envoyer à quelqu'un qui veut créer sa cave.
- `config.js` : adresse du script de la cave d'origine. Une adresse saisie dans les Réglages de l'app la remplace.
- `apps-script/Code.gs` : le script à coller dans le Google Sheet.
- `tools/build_single.py` : assemble l'app en un seul fichier pour la version Claude.

## Mise en route (une seule fois, environ 10 minutes)

### 1. Le script Google (relie le site au Sheet)

1. Ouvre le Google Sheet, puis **Extensions › Apps Script**.
2. Remplace tout le contenu de `Code.gs` par celui de [`apps-script/Code.gs`](apps-script/Code.gs), puis enregistre.
3. Recharge le Sheet, puis menu **Cave à vin › Choisir mon code d'accès** (une phrase longue, c'est bien).
   Le code est gardé dans la propriété de script `ACCESS_CODE`.
4. **Déployer › Nouveau déploiement**, type **Application Web** :
   - Exécuter en tant que : **Moi**
   - Qui a accès : **Tout le monde**
5. **Déployer**, puis **Autoriser l'accès**. Google affiche « Google n'a pas validé cette application » :
   c'est normal pour un script personnel, clique sur **Paramètres avancés › Accéder à … (non sécurisé)**.
6. Copie l'**URL de l'application Web** (elle finit par `/exec`).

Le script tourne avec ton compte Google : le Sheet reste privé. Sans le code d'accès, personne ne peut
lire ni modifier tes données.

### 2. La publication sur GitHub Pages

1. Dans le dépôt, **Settings › General › Danger Zone › Change visibility › Public**.
2. **Settings › Pages** : Source **Deploy from a branch**, branche **main**, dossier **/ (root)**, **Save**.
3. Après une minute, le site est en ligne à l'adresse `https://<ton-identifiant>.github.io/cave-a-vin/`.

Le code est public, mais il ne contient aucun secret : ni le code d'accès, ni rien qui ouvre le Sheet.

### 3. Sur chaque appareil

Ouvre le site, puis **Réglages** (icône en haut à droite) : colle l'URL du script et ton code d'accès.
Sur iPhone, **Partager › Sur l'écran d'accueil** donne une icône comme une app.

## Plusieurs caves

Le site est le même pour tout le monde. Sans adresse dans les Réglages, il se relie à la cave de `config.js`,
dont les lieux et les liens sont dans `ORIGINE` (`app.js`). Avec une autre adresse, il demande au script de cette
cave (action `info`) ses lieux (onglet **Listes**, A2:A20), le nom et le lien de son Sheet.
Le bouton **Ajouter par photo** n'apparaît que pour la cave d'origine, car il ouvre sa version Claude.

## Mettre à jour le script

Après une modification de `Code.gs` : **Déployer › Gérer les déploiements › crayon › Version : Nouvelle version › Déployer**.
L'URL ne change pas.
