<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Créez, choisissez, agrandissez et modifiez des images avec votre propre ComfyUI,<br>directement dans le chat de <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <b>Français</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> Version précoce, pas encore sur npm. Voir [ce qui a été testé](#ce-qui-a-été-testé).

## Installation

Il vous faut un [ComfyUI](https://github.com/comfyanonymous/ComfyUI) en marche, avec au moins un modèle d’images.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

En attendant sa sortie sur npm, clonez ce dépôt, lancez `npm install` et donnez le chemin du dossier à la place du nom. Redémarrez DSH, puis ouvrez **Plugins > Comfy Chat** et vérifiez l’adresse de ComfyUI. La page indique aussitôt si la connexion fonctionne.

## Utilisation

Demandez une image dans le chat : *« quatre versions d’un renard dans la neige, format large »*.

- **Les images apparaissent sous la réponse** et prennent forme pendant que ComfyUI travaille. Le chat reste libre pendant ce temps. Cliquez sur une image en cours de création pour annuler seulement celle-là.
- **Cliquez sur des images pour les sélectionner.** Une barre au-dessus de la zone de message propose alors **Agrandir**, **Variantes** et **Modifier**. Ces actions s’exécutent directement dans ComfyUI, sans attendre le modèle du chat ni consommer ses tokens.
- **Le bouton de réglages de la zone de message** vaut pour les nouvelles images de ce chat : format, nombre et modèle. **D’abord des brouillons** en crée de petites, rapidement ; sélectionnez les bonnes et appuyez sur **Finaliser**. Avec **Me montrer d’abord le prompt**, rien ne démarre avant que vous l’ayez lu, et vous pouvez le modifier.
- **Combiner** crée une nouvelle image à partir de celles que vous avez sélectionnées : *« la personne de l’image 3 porte le manteau de l’image 5 »*. Il faut pour cela un modèle d’édition.
- **Styles et personnages :** enregistrez des mots et un LoRA sous un nom dans les réglages, ou gardez une image comme personnage dans la barre latérale. Demandez ensuite *« Mia à la plage, peinture à l’huile »*, ou choisissez-les avec le bouton de réglages pour tout le chat.
- **Le menu … d’une image** propose plus : d’autres images semblables, une comparaison avec une autre, la copie de l’image ou de son prompt, le téléchargement et le masquage. Dans la barre latérale, vous pouvez aussi changer le prompt et relancer.
- **Ou dites-le simplement :** *« agrandis la 2 et la 3 »*, *« celle-ci, mais de nuit »*. Le modèle du chat connaît les numéros et votre sélection. Vous pouvez aussi demander plusieurs images différentes d’un coup : *« un renard, un chat et une chouette, une image chacun »*.
- **Modifier** ouvre l’image à côté du chat. Décrivez le changement pour toute l’image, ou peignez sur une zone : tout ce qui est en dehors de votre marque reste exactement comme avant. Vous pouvez revenir à n’importe quelle version. Pour une zone marquée, vous choisissez de changer ce qui s’y trouve ou d’y ajouter quelque chose. Marquez au pinceau, au rectangle ou au lasso, enlevez des parties, et agrandissez l’image ou ouvrez-la en grand pour les petits détails.
- **Des retouches toutes prêtes** dans la barre latérale : donnez **Plus d’espace** à une image, supprimez son arrière-plan, ou marquez un visage ou une main ratés et cliquez sur **Réparer cette partie**. Pour marquer un élément, cliquez dessus ou nommez-le. Chacune apparaît quand ComfyUI a le modèle nécessaire : un modèle d’édition, un modèle de suppression d’arrière-plan comme BiRefNet, ou SAM 3.
- **Vos propres images conviennent aussi.** Joignez-en une et dites ce qu’il faut en faire.
- **Ouvrir une image**, dans le bouton de réglages de la zone de message : choisissez un fichier de votre ordinateur. Si ComfyUI l’a créée, l’image apporte son propre workflow : vous pouvez en faire d’autres semblables ou changer son prompt.
- **Images**, dans la barre latérale gauche, montre les images terminées de tous vos chats, jour par jour. Vous pouvez les rechercher, revenir à leur chat, les télécharger ou les supprimer. La suppression efface aussi les fichiers : ComfyUI doit donc fonctionner sur le même ordinateur que DSH. Sélectionnez des images une à une, une journée entière ou toutes ; avec la touche Maj, vous sélectionnez tout ce qui se trouve entre deux images.

Le modèle du chat ne voit les images que si vous le lui demandez, car chacune occupe une partie de son contexte. Vous pouvez choisir toujours ou jamais à la place.

## Vos workflows

Sans configuration, le plugin utilise le premier checkpoint de ComfyUI. Pour de meilleurs résultats, choisissez vos propres workflows pour les nouvelles images, la modification, l’agrandissement et les variantes. Les workflows enregistrés dans ComfyUI apparaissent d’eux-mêmes dans la liste, sous-graphes compris, et vous pouvez importer des fichiers de workflow.

Le plugin trouve tout seul le prompt, le prompt négatif, la taille, le seed et l’image source. Un prompt qui remplit des wildcards fonctionne aussi : demandez d’exécuter le workflow avec son propre prompt. Sous **Configurer un workflow**, vous pouvez corriger cela, choisir les autres valeurs que le modèle du chat peut changer (par défaut les étapes et la guidance) et lui laisser une note, par exemple « bon pour les portraits, écrire des prompts courts ». Vous pouvez aussi y indiquer si son modèle préfère des tags ou des phrases, et les mots par lesquels chaque image commence ou qu’elle évite. Le modèle du chat lit tout cela avant d’écrire le premier prompt.

**Plusieurs modèles pour un workflow :** cochez ceux qui conviennent sous **Configurer un workflow**, choisissez le modèle habituel et ajoutez une note comme « anime ». Demandez ensuite *« le modèle anime »* ou *« la même chose avec chaque modèle »* pour les voir côte à côte. Le modèle du chat ne peut utiliser que les modèles cochés, car un modèle d’une autre famille échoue dans le même workflow.

**Les autres images enregistrées dans un workflow de modification** sont remplacées par celle que vous modifiez, pour que personne ne se glisse dans le résultat. Si une deuxième image doit rester, choisissez celle à remplacer sous **Configurer un workflow**.

Les workflows auxquels il manque un fichier de modèle ne sont pas proposés au modèle du chat, qui est informé du fichier manquant.

**La modification réussit le mieux avec un modèle d’édition**, qui suit des instructions comme « peins le mur en bleu ». Si vous ne choisissez aucun workflow de modification, le plugin regarde ce que contient votre ComfyUI :

| Modèle d’édition | Fichiers nécessaires dans ComfyUI |
|---|---|
| FLUX 3 Klein (premier choix) | le modèle distillé, l’encodeur de texte Qwen3-VL 4B et le VAE de FLUX.2 |
| Qwen Image Edit 2511 | le modèle, l’encodeur de texte Qwen2.5-VL 7B et le VAE de Qwen Image; bien plus rapide avec la LoRA Lightning en 4 étapes |

Il ne télécharge jamais rien. Sans jeu complet, il repeint l’image à partir d’une description avec le modèle qui l’a créée. Cela convient pour une nouvelle ambiance, mais mal pour « la même chose, avec le mur en bleu ». Les zones marquées suivent la même règle, et seul ce que vous avez marqué change.

## Paramètres

| Paramètre | Valeur habituelle | |
|---|---|---|
| Adresse | `http://127.0.0.1:8188` | Vue depuis l’ordinateur sur lequel DSH fonctionne |
| Nom de la clé API | vide | Nom d’un identifiant DSH ou d’une variable d’environnement, pour un ComfyUI protégé par une connexion |
| Nouvelles images, Modifier, Agrandir, Variantes | automatique | Le workflow que chacun exécute. Pour la modification, automatique signifie un modèle d’édition si vous en avez un |
| Images par demande | 4 | Quand vous ne précisez pas combien |
| D’abord des brouillons | désactivé | Les nouvelles images sont d’abord petites et rapides, à finaliser ensuite |
| Me montrer d’abord le prompt | désactivé | Rien ne démarre sans votre accord |
| Montrer les images au modèle du chat | quand vous le demandez | Ou toujours, ou jamais |
| Aperçus en direct | activé | |
| Me prévenir quand les images sont prêtes | désactivé | Une notification du navigateur ou de l’ordinateur pendant que vous faites autre chose |

## Bon à savoir

- Le navigateur ne parle jamais à ComfyUI. C’est DSH qui récupère les images : ComfyUI n’a donc besoin d’aucune option de démarrage particulière, et l’adresse et la clé restent du côté de DSH.
- Les images sont enregistrées sous `dsh-comfy-chat` dans le dossier de sortie de ComfyUI, quel que soit le dossier utilisé par le workflow dans ComfyUI. Si vous les y supprimez, le chat ne peut plus les afficher.
- Le plugin ne lit que les images jointes dans DSH ou situées dans le dossier du chat.
- Il ne touche ni aux pièces jointes ni aux brouillons de DSH, et il est conçu pour fonctionner à côté de [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), Claude style et better sidebar.
- Avec [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (après la 1.2.1), vos mascottes se tiennent sur la barre des images choisies et non devant, et l’une d’elles peint un tableau quand vos images sont prêtes. Elles reçoivent aussi un béret, un appareil photo et un biscuit palette. Cela se désactive dans leurs réglages, sous Mascottes.
- Il parle les huit langues de DSH et suit son réglage de langue. Ce que signale un nœud de ComfyUI reste dans les mots de ce nœud.
- Uniquement des images pour l’instant : ni vidéo ni son.

## Ce qui a été testé

Dans le navigateur, toujours avec Clean Paste, Claude style et better sidebar activés :

- Sous Windows avec DSH 0.3.0-rc.3, ComfyUI 0.49.0, de vrais modèles d’images et Claude comme modèle du chat : créer, agrandir, varier et modifier des images, zones marquées, plusieurs modèles côte à côte, annulation et redémarrage de DSH.
- Sous Linux avec DSH 0.3.0-rc.4, ComfyUI 0.50.0 et des remplaçants pour les deux modèles : la même chose, plus deux des workflows d’exemple de [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline).

Dans l'app de bureau DSH sous Windows, avec les mêmes vrais modèles : créer, agrandir, varier et modifier des images, une zone marquée, la page des paramètres, un collage avec Clean Paste et le rechargement.

## Développement

`npm install`, puis `npm run check` construit le plugin, vérifie les types et lance les tests. Le travail se fait sur `dev` ; les titres des pull requests suivent les [Conventional Commits](https://www.conventionalcommits.org), et fusionner `dev` dans `main` prépare une version. La conception est décrite dans la [documentation](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md), en anglais.

Inspiré par [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [Licence MIT](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE).
