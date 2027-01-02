# Ma cave à vin

Webapp d'inventaire de vin reliée au Google Sheet « Cave à vin – Inventaire ».
Lieux propres à chaque cave, carte des régions, recherche, filtres, tri,
quantités, bouton « Bu » avec note sur 20 et archives. Deux carnets à part : **Ailleurs** (vins bus au
restaurant, chez des amis) et **Envies** (bouteilles à trouver), chacun dans son onglet du Sheet.

**On t'a envoyé un lien et un code ?** Lis le [guide](https://jbgernet.github.io/cave-a-vin/guide.html).

Le même code tourne à deux endroits :

| | Version GitHub (ce site) | Version Claude (artifact) |
|---|---|---|
| Accès au Sheet | script Google Apps Script gratuit | connecteur Google Sheets de Claude |
| Ajout par photo | ouvre la version Claude | Claude lit 1 à 3 photos |
| Coût | gratuit | inclus dans l'abonnement Claude |

## Fichiers

- `index.html`, `style.css`, `app.js` : l'app.
- `guide.html` : le guide des personnes invitées avec un code.
- `caves.html` : la page de gestion des caves partagées (créer, changer le code, supprimer).
- `serveur/worker.js` : le serveur des caves partagées, un seul fichier à coller dans un Worker Cloudflare.
- `config.js` : adresse du script de la cave d'origine (une adresse saisie dans les Réglages la remplace) et adresse du serveur des caves partagées.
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

## Les caves partagées, sans Google Sheet

Chaque personne invitée reçoit un lien et un code `CAVE-XXXX-XXXX-XXXX-XXXX`. L'app reconnaît cette forme de code
et parle alors au serveur, au lieu du script Google. Chaque demande ne voit que la cave de son code, et le
serveur ne garde que l'empreinte des codes.

### Installer le serveur chez Cloudflare (une seule fois)

Tout se fait dans le [tableau de bord Cloudflare](https://dash.cloudflare.com), avec un compte gratuit.

1. **La base, dans l'Union européenne.** Page **D1 SQL database**, puis **Create Database**. Nom : `cave-a-vin`.
   Dans **Data location**, choisis **Specify jurisdiction**, puis **EU**, et **Create**. Ce choix ne peut plus être changé ensuite.
2. **Le serveur.** Page **Workers & Pages**, puis **Create application**, **Start with Hello World!**. Nom : `cave-a-vin`, puis **Deploy**.
3. **Le lien entre les deux.** Dans ce Worker, onglet **Bindings**, **Add binding**, **D1 database**.
   Nom de variable : `DB`, en majuscules. Base : `cave-a-vin`.
4. **Le code de gestion.** Dans **Settings**, partie **Variables and Secrets**, ajoute une variable de type **Secret**, nommée `ADMIN_CODE`.
   Sa valeur est ton code de gestion, au moins 12 caractères. Garde-le bien, il ne sera plus affiché.
5. **Le programme.** **Edit code** (`</>`), efface tout, colle le contenu de
   [`serveur/worker.js`](https://raw.githubusercontent.com/jbgernet/cave-a-vin/main/serveur/worker.js), puis **Deploy**.
6. Ouvre l'adresse du Worker, du type `https://cave-a-vin.<compte>.workers.dev`. Elle doit dire « Cave à vin : le serveur est en ligne. »
7. Mets cette adresse dans `serverUrl` (`config.js`), puis ouvre `caves.html` sur le site pour créer une cave.

Pour mettre le serveur à jour, refais l'étape 5. Les tables de la base se créent toutes seules.

À savoir : la base est stockée et exécutée dans l'UE, mais Cloudflare est une entreprise américaine et son réseau peut
traiter une demande ailleurs. L'offre gratuite donne [100 000 demandes par jour](https://developers.cloudflare.com/workers/platform/pricing/)
et 500 Mo par base. Au-delà, le serveur s'arrête jusqu'au lendemain (minuit UTC).

## Plusieurs caves avec Google Sheets

Le site est le même pour tout le monde. Sans adresse dans les Réglages, il se relie à la cave de `config.js`,
dont les lieux et les liens sont dans `ORIGINE` (`app.js`). Avec une autre adresse, il demande au script de cette
cave (action `info`) ses lieux (onglet **Listes**, A2:A20), le nom et le lien de son Sheet.
Le bouton **Ajouter par photo** n'apparaît que pour la cave d'origine, car il ouvre sa version Claude.

## Mettre à jour le script

Après une modification de `Code.gs` : dans le Google Sheet, **Extensions › Apps Script**, remplace tout le code par
[celui du dépôt](https://raw.githubusercontent.com/jbgernet/cave-a-vin/main/apps-script/Code.gs) et enregistre. Puis **Déployer › Gérer les déploiements › crayon › Version : Nouvelle version › Déployer**.
L'URL et le code d'accès ne changent pas.
