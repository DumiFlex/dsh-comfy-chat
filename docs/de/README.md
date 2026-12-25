<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">Bilder mit dem eigenen ComfyUI erzeugen, auswählen, hochskalieren und bearbeiten,<br>direkt im Chat von <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>.</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ja/README.md">日本語</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <b>Deutsch</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> Frühe Version, noch nicht auf npm. Siehe [Was getestet wurde](#was-getestet-wurde).

## Installation

Sie brauchen ein laufendes [ComfyUI](https://github.com/comfyanonymous/ComfyUI) mit mindestens einem Bildmodell.

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

Solange es nicht auf npm ist, klonen Sie dieses Repository, führen `npm install` aus und geben statt des Namens den Pfad des Ordners an. Starten Sie DSH neu, öffnen Sie dann **Plugins > Comfy Chat** und prüfen Sie die Adresse von ComfyUI. Die Seite zeigt sofort, ob es verbunden ist.

## Verwenden

Bitten Sie im Chat um ein Bild: *„vier Versionen von einem Fuchs im Schnee, Breitformat“*.

- **Die Bilder erscheinen unter der Antwort** und entstehen dort, während ComfyUI arbeitet. Der Chat ist in der Zwischenzeit frei. Klicken Sie auf ein Bild, das noch entsteht, um nur dieses abzubrechen.
- **Klicken Sie auf Bilder, um sie auszuwählen.** Eine Leiste über dem Nachrichtenfeld bietet dann **Hochskalieren**, **Varianten** und **Bearbeiten** an. Das läuft direkt in ComfyUI, ohne auf das Chat-Modell zu warten oder seine Token zu verbrauchen.
- **Der Einstellungsknopf im Nachrichtenfeld** gilt für die neuen Bilder dieses Chats: Format, Anzahl und Modell. **Zuerst Entwürfe** erstellt sie klein und schnell; wählen Sie die guten aus und klicken Sie auf **Fertigstellen**. Mit **Prompt vorher zeigen** startet nichts, bevor Sie den Prompt gelesen haben, und Sie können ihn ändern.
- **Kombinieren** macht aus den ausgewählten Bildern ein neues: *„Die Person aus Bild 3 trägt den Mantel aus Bild 5“*. Dafür braucht es ein Bearbeitungsmodell.
- **Stile und Figuren:** Speichern Sie Wörter und ein LoRA unter einem Namen in den Einstellungen, oder behalten Sie ein Bild in der Seitenleiste als Figur. Bitten Sie dann um *„Mia am Strand, als Ölgemälde“*, oder wählen Sie sie mit dem Einstellungsknopf für den ganzen Chat.
- **Das … an einem Bild** bietet mehr: ähnliche Bilder, den Vergleich mit einem anderen, Bild oder Prompt kopieren, herunterladen und ausblenden. In der Seitenleiste können Sie auch den Prompt ändern und ihn noch einmal ausführen.
- **Oder sagen Sie es einfach:** *„mach 2 und 3 größer“*, *„dieses, aber bei Nacht“*. Das Chat-Modell kennt die Nummern und Ihre Auswahl. Auch mehrere verschiedene Bilder gehen auf einmal: *„ein Fuchs, eine Katze und eine Eule, je ein Bild“*.
- **Bearbeiten** öffnet das Bild neben dem Chat. Beschreiben Sie die Änderung für das ganze Bild, oder malen Sie über einen Bereich: Alles außerhalb Ihrer Markierung bleibt genau, wie es war. Sie können zu jeder Version zurückkehren. Bei einem markierten Bereich wählen Sie, ob sich dort etwas ändern oder etwas Neues hinzukommen soll. Markieren Sie mit Pinsel, Rechteck oder Lasso, nehmen Sie Teile wieder weg, und zoomen Sie oder öffnen Sie die große Ansicht für Kleines.
- **Fertige Korrekturen** in der Seitenleiste: Geben Sie einem Bild **Mehr Umgebung**, entfernen Sie den Hintergrund, oder markieren Sie ein misslungenes Gesicht oder eine Hand und klicken Sie auf **Stelle reparieren**. Zum Markieren klicken Sie etwas an oder nennen es. Jede erscheint, sobald ComfyUI das passende Modell hat: ein Bearbeitungsmodell, ein Modell zum Freistellen wie BiRefNet oder SAM 3.
- **Ihre eigenen Bilder gehen auch.** Hängen Sie eines an und sagen Sie, was damit geschehen soll.
- **Bild öffnen**, im Einstellungsknopf des Nachrichtenfelds: Wählen Sie eine Datei von Ihrem Computer aus. Stammt das Bild von ComfyUI, bringt es seinen eigenen Workflow mit. Sie können dann ähnliche erstellen oder den Prompt ändern.
- **Bilder** in der linken Seitenleiste zeigt die fertigen Bilder aus allen Ihren Chats, Tag für Tag. Sie können sie durchsuchen, zu ihrem Chat zurückgehen, sie herunterladen oder löschen. Beim Löschen verschwinden auch die Dateien, deshalb muss ComfyUI dafür auf demselben Computer wie DSH laufen. Wählen Sie einzelne Bilder, einen ganzen Tag oder alle aus; mit gedrückter Umschalttaste wählen Sie alles dazwischen aus.

Das Chat-Modell sieht die Bilder nur, wenn Sie es darum bitten, weil jedes etwas von seinem Kontext verbraucht. Sie können das auf immer oder nie umstellen.

## Ihre Workflows

Ohne Einrichtung verwendet das Plugin den ersten Checkpoint, den ComfyUI hat. Für bessere Ergebnisse wählen Sie eigene Workflows für neue Bilder, zum Bearbeiten, zum Hochskalieren und für Varianten. In ComfyUI gespeicherte Workflows erscheinen von selbst in der Liste, auch solche mit Subgraphen, und Sie können Workflow-Dateien importieren.

Das Plugin findet Prompt, negativen Prompt, Größe, Seed und Ausgangsbild selbst. Ein Prompt, der Wildcards ausfüllt, funktioniert auch: Bitten Sie darum, den Workflow mit seinem eigenen Prompt auszuführen. Unter **Workflow einrichten** können Sie das korrigieren, festlegen, welche anderen Werte das Chat-Modell ändern darf (normalerweise Schritte und Guidance), und ihm einen Hinweis hinterlassen, etwa „gut für Porträts, kurze Prompts schreiben“. Dort legen Sie auch fest, ob sein Modell Tags oder Sätze braucht und mit welchen Wörtern jedes Bild beginnt oder was es vermeidet. Das Chat-Modell liest all das, bevor es den ersten Prompt schreibt.

**Mehrere Modelle für einen Workflow:** Haken Sie unter **Workflow einrichten** die passenden an, wählen Sie das übliche, und ergänzen Sie eine Notiz wie „Anime“. Bitten Sie dann um *„das Anime-Modell“* oder *„dasselbe mit jedem Modell“*, um sie nebeneinander zu sehen. Das Chat-Modell kann nur angehakte Modelle verwenden, weil ein Modell einer anderen Familie im selben Workflow scheitert.

**Andere Bilder, die in einem Bearbeitungs-Workflow gespeichert sind,** werden durch das Bild ersetzt, das Sie bearbeiten, damit niemand Fremdes im Ergebnis auftaucht. Soll ein zweites Bild bleiben, wählen Sie unter **Workflow einrichten**, welches ersetzt wird.

Workflows, denen eine Modelldatei fehlt, stehen dem Chat-Modell nicht zur Verfügung. Es erfährt, welche Datei fehlt.

**Bearbeiten gelingt am besten mit einem Bearbeitungsmodell**, das Anweisungen wie „mach die Wand blau“ befolgt. Wenn Sie keinen Workflow zum Bearbeiten wählen, sieht das Plugin nach, was Ihr ComfyUI hat:

| Bearbeitungsmodell | Dateien, die es in ComfyUI braucht |
|---|---|
| FLUX 3 Klein (erste Wahl) | das destillierte Modell, der Text-Encoder Qwen3-VL 4B und der VAE von FLUX.2 |
| Qwen Image Edit 2511 | das Modell, der Text-Encoder Qwen2.5-VL 7B und der VAE von Qwen Image; viel schneller mit der Lightning-LoRA für 4 Schritte |

Es lädt nie etwas herunter. Ohne vollständigen Satz malt es das Bild nach einer Beschreibung mit dem Modell neu, das es erzeugt hat. Das eignet sich für eine neue Stimmung, aber schlecht für „dasselbe, aber die Wand ist blau“. Für markierte Bereiche gilt dieselbe Regel, und nur das Markierte ändert sich.

## Einstellungen

| Einstellung | Üblicher Wert | |
|---|---|---|
| Adresse | `http://127.0.0.1:8188` | Gesehen von dem Computer, auf dem DSH läuft |
| Name des API-Schlüssels | leer | Name eines DSH-Zugangs oder einer Umgebungsvariable, für ein ComfyUI mit Anmeldung |
| Neue Bilder, Bearbeiten, Hochskalieren, Varianten | automatisch | Welchen Workflow jede davon ausführt. Beim Bearbeiten heißt automatisch: ein Bearbeitungsmodell, falls Sie eines haben |
| Bilder pro Anfrage | 4 | Wenn Sie keine Anzahl nennen |
| Zuerst Entwürfe | aus | Neue Bilder entstehen zuerst klein und schnell und werden später fertiggestellt |
| Prompt vorher zeigen | aus | Es startet erst, wenn Sie zustimmen |
| Dem Chat-Modell Bilder zeigen | wenn Sie darum bitten | Oder immer, oder nie |
| Live-Vorschau | an | |
| Melden, wenn Bilder fertig sind | aus | Eine Mitteilung des Browsers oder Computers, während Sie etwas anderes tun |

## Gut zu wissen

- Der Browser spricht nie mit ComfyUI. DSH holt die Bilder, deshalb braucht ComfyUI keine besonderen Startoptionen, und Adresse und Schlüssel bleiben auf der Seite von DSH.
- Bilder werden im Ausgabeordner von ComfyUI unter `dsh-comfy-chat` gespeichert, egal welchen Ordner der Workflow in ComfyUI verwendet. Wenn Sie sie dort löschen, kann der Chat sie nicht mehr zeigen.
- Das Plugin liest nur Bilder, die in DSH angehängt sind oder im Ordner des Chats liegen.
- Es lässt Anhänge und Entwürfe von DSH in Ruhe und ist dafür gemacht, neben [Clean Paste](https://github.com/DumiFlex/dsh-clean-paste), Claude style und better sidebar zu laufen.
- Mit [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (neuer als 1.2.1) stehen Ihre Maskottchen auf der Leiste mit den ausgewählten Bildern statt davor, und eines malt ein Bild, wenn Ihre fertig sind. Dazu gibt es eine Baskenmütze, eine Kamera und einen Palettenkeks. Abschalten lässt sich das in ihren Einstellungen unter Maskottchen.
- Es spricht alle acht Sprachen von DSH und folgt dessen Spracheinstellung. Was ein Node von ComfyUI meldet, bleibt im Wortlaut des Nodes.
- Vorerst nur Bilder: kein Video, kein Ton.

## Was getestet wurde

Im Browser, immer mit eingeschaltetem Clean Paste, Claude style und better sidebar:

- Unter Windows mit DSH 0.3.0-rc.3, ComfyUI 0.49.0, echten Bildmodellen und Claude als Chat-Modell: Bilder erzeugen, hochskalieren, variieren und bearbeiten, markierte Bereiche, mehrere Modelle nebeneinander, abbrechen und DSH neu starten.
- Unter Linux mit DSH 0.3.0-rc.4, ComfyUI 0.50.0 und Platzhaltern für beide Modelle: dasselbe, dazu zwei der Beispiel-Workflows von [Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline).

In der DSH-Desktop-App unter Windows, mit denselben echten Modellen: Bilder erzeugen, hochskalieren, variieren und bearbeiten, ein markierter Bereich, die Einstellungsseite, ein Einfügen mit Clean Paste und Neuladen.

## Entwicklung

`npm install`, danach baut `npm run check` das Plugin, prüft die Typen und führt die Tests aus. Gearbeitet wird auf `dev`; Titel von Pull Requests folgen [Conventional Commits](https://www.conventionalcommits.org), und wenn `dev` in `main` gemergt wird, entsteht ein Release. Der Aufbau ist in den [Unterlagen](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md) beschrieben, auf Englisch.

Angeregt durch [dsh-comfyui](https://github.com/fandc520/dsh-comfyui). [MIT-Lizenz](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE).
