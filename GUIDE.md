# Finly — ce qu'il faut savoir

- **Adresse de l'appli** : l'adresse Netlify du site (ex. `https://finly-app.netlify.app`).

## Installer sur l'iPhone
Ouvrez le lien dans **Safari** → bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.

## Comptes
- À la première ouverture, chacun est connecté automatiquement en « invité » : la progression est sauvegardée en ligne.
- **Profil → Créer mon compte** (e-mail + mot de passe) : la progression est rattachée au compte et se retrouve sur un autre téléphone avec **Se connecter**.
- Le compte créé avec l'e-mail du créateur devient automatiquement le **compte créateur** (tableau de bord, codes, liens de paiement).

## Bon à savoir
- **IA** (lecture des photos, coach) : passe par `worker/index.js` et l'IA de Cloudflare (Workers AI), sur Cloudflare seulement.
- **Enregistrement direct de fichiers** : fonction propre à claude.ai, l'appli affiche ses textes et solutions de secours à la place.
- **Hébergement** : Netlify. **Base de données** : Supabase.
