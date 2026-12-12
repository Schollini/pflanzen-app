# Cultor Flora

Gießplan und Pflegetagebuch für Zimmerpflanzen, als Web-App fürs iPhone. (Bis 2.20.0 hieß die App „Pflanzpate“.)

## Ideen für später (noch nicht freigegeben)

- **Anbaukalender für Garten und Gemüse** (Sprachnachricht vom 10.12.2026): Wer draußen anbaut und Obst oder Gemüse ziehen will, bekommt automatisch Termine in den Plan, auch ohne eigenen Eintrag: „ab jetzt drinnen vorziehen“ (z. B. Februar, Kohl, Möhren), „ab jetzt rauspflanzen“, „Erntezeit“. Gedacht vor allem für Einsteiger, für Erfahrene abschaltbar; eigene Termine lassen sich anlegen.
- **Vorwarnung mit Samen-Einkauf:** „Nächste Woche beginnt die Vorziehzeit für Kohlrabi, besorg dir bis dahin Samen“, mit der Einkaufsliste verbunden; optional günstige Angebote (Marktguru, kaufDA, Prospekte, Preisvergleich), passend zur Shop-Suche in der Wunschliste.
- **„Demnächst“ für die Pflege:** umtopfen ab …, nicht mehr düngen, weil der Winter kommt. Für vorhandene Pflanzen gibt es das schon als Saison-Termine; neu wäre es für Pflanzen, die man noch nicht hat.
- Hinweis: Echte Benachrichtigungen ohne geöffnete App bräuchten einen eigenen Server mit laufenden Kosten; machbar sind Hinweise in der App und Einträge im iPhone-Kalender.
- Außerdem offen: Shop-Suche in der Wunschliste (Hornbach, OBI, Dehner, Pflanzen-Kölle, kaufDA), Unterseiten im neuen Aussehen, doppelte Arten im gemeinsamen Haushalt zusammenführen, Mondkalender, Ernte- und Blütekalender, Urlaubsvertretung, automatische Sicherung, App Store, Maskottchen. Bewusst nicht: Pflanzenwert per KI schätzen.

## Urheberhinweis (2.21.1)

- `LICENSE`: Alle Rechte vorbehalten (deutsch und englisch). Erlaubt ist nur die private Nutzung der App unter der eigenen Adresse; Bestandteile Dritter (Schrift, Firebase, jsQR, QR-Code-Generator) behalten ihre Lizenzen.
- Unten in den Einstellungen steht „© 2026 Schollini. Alle Rechte vorbehalten.“

## Neuer Name: Cultor Flora (2.21.0)

- App heißt jetzt „Cultor Flora“ (lateinisch etwa „Pfleger der Pflanzen“): Titel, Home-Bildschirm-Name, Start-Bildschirm, Tour, Einladungstexte, Kalendereinträge und Dateinamen.
- Neues Icon: großes helles C wie eine schützende Hand, aus der ein Keimling wächst, auf Dunkelgrün (#1F5A3B). Neue Startbilder (hell #F5F3EE, dunkel #0D1310) im gleichen Maß wie der Start-Bildschirm in der App.
- Unverändert (technisch): Webadresse und Repository `pflanzen-app`, Firebase-Projekt `pflanzpate`, interne Schlüssel (`pflanzen.*`, Einladungs-Salze), damit Daten, Freunde und Einladungen weiter funktionieren.
- Gemeinsamer Haushalt: Beim Start bestätigt die App die Mitgliedschaft mit dem gespeicherten Geheimnis. So bleibt man nach einer Neuinstallation mit Sicherung (neue Anmeldung) Mitglied.
- iPhone: Name und Icon auf dem Home-Bildschirm übernimmt iOS nur beim Hinzufügen. Wer das neue Icon dort sehen will, muss die App neu zum Home-Bildschirm hinzufügen (vorher Sicherung, weil iOS beim Entfernen die Daten der App löscht).

## Was die App kann

**Pflanze per Foto hinzufügen (Phase 2):** Foto machen, ein paar Fragen zum Standort beantworten, und die KI (Google Gemini) erkennt die Art, erstellt ein komplettes Pflegeprofil mit an den Standort angepassten Gießabständen und macht einen Gesundheitscheck. Den kostenlosen Schlüssel trägst du unter „Einstellungen“ ein. Er bleibt auf dem Gerät.

**Pflege eintragen:** Gießen, Düngen, Umtopfen und Schädlingsbehandlung mit Foto und Notiz. Auf Wunsch wertet die KI den Eintrag aus und schlägt neue Gießabstände, eine Düngepause und einen Nachsorgeplan vor.

**Gesundheitschecks:** Gießen mit Foto lässt sich von der KI prüfen, und im Reiter „Gesundheit“ geht jederzeit ein Check mit Foto. Die KI vergleicht mit früheren Checks und sagt, ob es besser oder schlechter wird.

**Pflegekalender:** Auf der Startseite zeigt „Im Monat“, welche Pflanzen gedüngt, umgetopft oder vermehrt werden können.

**Startseite:** Liste oder Regal mit Foto-Kacheln, sortiert nach Fälligkeit oder nach Räumen. Die Gießrunde führt Raum für Raum durch alle fälligen Pflanzen.

**Frag die KI:** Eigene Fragen zu jeder Pflanze, mit Folgefragen und Speichern als Notiz.

**Fotos:** Galerie pro Pflanze mit Vorher-nachher-Vergleich und Erinnerung an Fortschrittsfotos.

**Ableger:** Stecklinge als eigene Pflanzen mit den Stadien Wasser oder Anzuchterde, Bewurzelt und Eingetopft.

**Plan:** Was in den nächsten 14 Tagen ansteht, mit Wochenleiste, hochgerechneten Gießterminen, Saison-Terminen und laufender Nachsorge.

**Entdecken:** KI-Vorschläge für neue Pflanzen passend zu Raum und Fenster, Wunschliste und Einkaufsliste.

**Arten:** Steckbriefe unter „Einstellungen“, unbenutzte Arten lassen sich löschen.

**Statistik:** Gießen pro Monat, Pünktlichkeit pro Pflanze und Gesundheitsverlauf.

**Design:** Dunkelmodus nach iPhone-Einstellung, Startbilder, Jahreszeiten-Illustrationen.

**Gieß-Erinnerung:** Unter „Einstellungen“ einen wiederkehrenden Kalendertermin mit Hinweiston anlegen, dazu optional Saison-Termine wie „Düngesaison beginnt“ oder „Umtopfzeit“.

**Datensicherung:** Unter „Einstellungen“ alles inklusive Fotos als eine Datei sichern, z. B. über „In Dateien sichern“ in iCloud Drive, und auf jedem Gerät wieder importieren. Beim Import bleibt Vorhandenes erhalten.

**Updates:** Die App prüft beim Öffnen, ob es eine neue Version gibt, und bietet dann „Jetzt laden“ an.

**Grundfunktionen (Phase 1):**

- Pflanzenarten anlegen, mit Gießabstand für Sommer (April bis September) und Winter (Oktober bis März), Dünge- und Umtopfmonaten, Licht, Erde und Hinweisen
- Pflanzen anlegen, mit Art, Standort, Foto und optional eigenen Gießabständen
- Gießen per Tipp auf den Wasserstand eintragen, oder mit Datum, Foto und Notiz
- Startseite mit „Heute gießen“, „In den nächsten Tagen“ und „Später“
- Verlauf pro Pflanze mit allen Fotos

Alle Daten und Fotos bleiben auf dem Gerät. Nur bei der Analyse wird das eine Foto an Google Gemini geschickt. Es gibt keinen eigenen Server und keine laufenden Kosten.

## Aufs iPhone holen

1. Die Adresse der App in **Safari** öffnen: https://schollini.github.io/pflanzen-app/
2. Unten auf **Teilen** tippen, dann **Zum Home-Bildschirm**.
3. Die App ab jetzt über das Icon auf dem Home-Bildschirm öffnen.

Wichtig: Die Daten gehören zu der App auf dem Home-Bildschirm. Was du im normalen Safari-Tab einträgst, siehst du dort nicht.

## Technik

- Reines HTML, CSS und JavaScript, ohne Build-Schritt
- Speicher: IndexedDB im Browser
- Offline-Nutzung über einen Service Worker
- Schrift: Bricolage Grotesque (SIL Open Font License, siehe `fonts/OFL.txt`)
- QR-Codes: qrcode-generator von Kazuhiko Arase (MIT-Lizenz, `js/vendor/qrcode.mjs`)
- QR-Codes lesen: jsQR 1.4.0 von Cosmo Wolfe (Apache License 2.0, `js/vendor/jsqr.mjs`, wird erst beim Scannen geladen)

## Pflanze eintragen: Umtopfen (2.9.4)

Bei „Kürzlich umgetopft?“ gibt es auch „Noch im Kauftopf“ und „Weiß ich nicht“. Dann trägt die App kein Datum ein und rechnet keine Schonzeit nach dem Umtopfen. Frisch gekaufte Pflanzen bekommen im Eingewöhnungsplan den Schritt „Wurzeln prüfen“, alle anderen den Hinweis „Umtopfen prüfen“ in den Umtopf-Monaten ihrer Art.

## Weniger auf einmal (2.10.0)

Rückmeldung von Nutzern: zu viele Informationen auf einmal, man weiß nicht, was man lesen soll. Deshalb:

- Willkommens-Tour: 3 kurze Karten statt 10 (rund 75 statt 400 Wörter).
- Startseite: Die Pflanzen stehen direkt unter dem Gießrunde-Knopf. Das Profil ist ein kleines Bild oben rechts, die Jahreszeit eine Zeile unter dem Datum. Es erscheint höchstens ein Hinweis auf einmal, an die Sicherung wird erst nach der ersten Woche erinnert. Der Gieß-Tipp verschwindet, sobald man dreimal gegossen hat. Wer die Reihenfolge der Startseite nie geändert hat, bekommt die neue automatisch.
- Aufgaben: Die Karte heißt „Als Nächstes“ und zeigt höchstens 3, ohne Punkteangabe. In den Einstellungen unter „Aufgaben und Punkte“ lässt sich jede Aufgabenart abschalten.
- Punkte, Stufen und Abzeichen: Automatisch erscheinen sie für neue Nutzer erst nach 7 Tagen oder 10 Mal Gießen, mit einem kurzen Hinweis. Wer sie schon kennt, behält sie. Lassen sich ganz an- oder abschalten; aus heißt auch: keine Meldungen, kein Konfetti, Profil nur mit Sammlung.
- Pflanzenseite: Oben nur Gießen und höchstens 3 Merkmale (Warnungen zuerst). Erdfeuchte-Vorhersage und Stufe stehen im Reiter „Pflege“, Raumklima ohne Messung ist eine schmale Zeile.
- Entdecken (2.10.1): vier Reiter Katalog, Ideen, Aussaat und Listen (Wunsch- und Einkaufsliste), immer nur einer sichtbar. Der zuletzt gewählte Reiter bleibt, Verweise aus der App öffnen direkt den passenden (`#/discover?tab=sow` usw.). Im Katalog stehen die Filter in einer wischbaren Zeile, Sortieren ist ein Auswahlfeld, die Karten immer zweispaltig.
- Plan (2.10.2): Die 14 Tage stehen als Leiste oben, darunter nur der gewählte Tag (anfangs heute). Punkte unter jedem Tag: blau für Gießen, grün für alles andere. An leeren Tagen springt „Nächster Termin“ zum nächsten Tag mit Einträgen. Der Hinweis zu hochgerechneten Gießterminen steht nur bei Tagen in der Zukunft.

## Gemeinsamer Haushalt (2.20.0)

- Einstellungen → „Gemeinsamer Haushalt“: Haushalt gründen (danach erscheint gleich die Einladung) (Link, QR-Code, Code wie bei Freunden) oder eine Einladung annehmen. Der Einladungslink trägt `&k=h`; das Annehmen-Fenster unter „Freunde“ erkennt Haushalts-Einladungen selbst.
- Gemeinsam sind Pflanzen, Arten, Gießen und alle Einträge, Fotos, Aussaaten, Wunsch- und Einkaufsliste, Raumklima und Bildausschnitte. Jeder für sich bleiben Profil, Punkte, Stufen und Abzeichen, Freunde, alle Einstellungen und der KI-Schlüssel.
- Beim Beitreten wird zusammengelegt: die Pflanzen beider kommen in den Haushalt, nichts geht verloren.
- Wer gegossen oder eingetragen hat, steht im Verlauf („von Anna“). Einträge der anderen bringen dir keine Punkte und Abzeichen und erscheinen nicht als deine Neuigkeit bei Freunden, zählen aber für den Zustand der Pflanze.
- Technik (`js/hhsync.js`): je Datensatz ein Dokument `households/{hid}/recs/{rid}`, verschlüsselt mit dem Haushaltsschlüssel aus der Einladung. Hochgeladen wird nur, was sich laut Fingerabdruck geändert hat; Gelöschtes geht als leerer Datensatz raus. Listen (Aussaaten, Wunsch- und Einkaufsliste) werden je Eintrag abgeglichen, damit gleichzeitiges Hinzufügen nichts überschreibt; sonst gilt der zuletzt angekommene Stand. Fotos gehen verkleinert (1080 px) nach `households/{hid}/photos`, das Vorschaubild entsteht beim Empfänger. Der Beobachter liest nur, was seit dem letzten Abgleich neu ist. Stand und Fingerabdrücke liegen in `meta 'hh'` und `meta 'hh-sync'` (kommen mit in die Sicherung).
- Verlassen: Alles bleibt auf dem iPhone, es wird nur nicht mehr abgeglichen.
- **Wichtig:** Die neuen Regeln aus `firestore.rules` müssen in der Firebase-Konsole unter Firestore Database → Regeln eingefügt und veröffentlicht werden, sonst meldet die App „In Firebase müssen die neuen Regeln veröffentlicht werden“.

## Fensterbank-Ansicht entfernt (2.19.2)

- Die Startseiten-Ansicht „Fensterbank“ (gezeichnetes Fenster je Raum) ist weg, samt `js/scene.js`, Stilen und Symbol. Die Namen darin waren seit 2.18.0 riesig und überlappten (Klassenname `.sc-name` doppelt vergeben). Wer sie gewählt hatte, sieht jetzt „Kreise“; die Sortierung nach Räumen bleibt.
- Zur Wahl stehen Kreise, Liste und Kacheln.

## Freunde: kein endloses „Verbinde …“ mehr (2.19.1)

- Beim Verbinden wartet die App nicht mehr darauf, dass der Server das eigene Dokument bestätigt. Antwortet er nicht (Netz, aufgebrauchtes Tageskontingent bei Firebase), blieb sonst „Verbinde …“ für immer stehen. Die Änderung liegt im Speicher auf dem iPhone und geht raus, sobald der Server wieder antwortet; Freunde und ihr letzter Stand erscheinen aus dem Speicher.
- Hängt das Verbinden trotzdem länger als 20 Sekunden (z. B. bei der Anmeldung), erscheint „Der Server antwortet gerade nicht (bei der Anmeldung). Neuer Versuch in einer Minute.“ mit „Nochmal versuchen“. Ein abgebrochener Versuch hängt keine Beobachter mehr an (`connectGen`).
- Die Freunde-Seite zeichnet sich neu, wenn sich der Verbindungsstand ändert (vorher nur, wenn sich Inhalte änderten).

## Aussaat-Ansicht wählbar, Pflanzen im Profil (2.19.0)

- Aussaat: Über „Laufend N“ lässt sich die Ansicht wählen (`pflanzen.sowView`): große Karten zum Wischen (Standard), kleine Karten im Raster (zwei Spalten, Vorschaubilder) oder Kreise (rundes Bild, Ring = Phase im Plan, gelb wenn heute etwas zu tun ist). Im Raster und bei Kreisen steht „Heute“ über den Aussaaten, damit es bei vielen nicht nach unten rutscht.
- „Heute“ fasst gleiche Aufgaben mehrerer Aussaaten in einer Zeile zusammen („Erde feucht halten – Palme 1, Palme 2 und 4 weitere“). Ein Haken trägt es bei allen ein, nochmal tippen nimmt es bei allen zurück. Einzeln abhaken geht auf der Seite der Aussaat. Nach dem Tippen wird nur „Heute“ neu aufgebaut, die Karten mit Fotos bleiben stehen.
- Profil: Gleich unter Name und Stufe stehen „Deine Pflanzen“ als runde Bilder (ohne Archiv, nach EP sortiert). Mit Punkten zeigt der Ring den Weg zur nächsten Stufe der Pflanze und ein Schild die Stufe. Erst 8, „Alle N zeigen“ klappt den Rest auf. Tippen öffnet die Pflanze.

## Aussaat-Haken ohne Flackern (2.18.2)

- Haken unter „Heute“ auf der Aussaat-Seite ändern nur sich selbst, die Zeile oben und den Punkt am Reiter; die Seite wird nicht mehr neu gezeichnet, darum flackern die Fotos nicht mehr.
- Zurücknehmen einer Feucht-Aufgabe (z. B. „Erde feucht halten“) nimmt auch das Feuchthalten von heute zurück. Vorher kam der Haken nach dem Neuzeichnen wieder.
- Große Titelfotos (Fotokarten auf der Startseite, Kopf der Pflanzenseite, Aussaat-Karten) bleiben zwischen zwei Ansichten im Speicher (`photoUrl(id, 'cover')`, aufgeräumt nach dem Zeichnen ab 16 Stück), damit sie beim Aktualisieren nicht kurz schwarz werden.

## Aussaat-Karte: Zeichnung kleiner (2.18.1)

- Die Keimling-Zeichnung auf Aussaat-Karten ohne Foto ist kleiner und steht höher, damit sie den Namen nicht berührt.

## Neues Aussehen, Teil 2: Aussaat, Plan, Entdecken, Freunde, Profil (2.18.0)

- Gemeinsamer Kopf der Hauptseiten (`.page-hero`): großer Titel, darunter eine Zeile, rechts runde weiße Knöpfe ohne Rand. Abschnittstitel (`.sub-title`) klein und grau. Reiter auf Profil und Entdecken als unterstrichene Wörter.
- Aussaat: jede laufende Aussaat als große Karte (Foto oder Keimling-Zeichnung, „Phase 3 von 6“, Tag, jeder Samen als Punkt: voll gekeimt, Kreis liegt noch, gestrichelt weg, darunter „1 von 4 gekeimt“). Mehrere Karten lassen sich wischen. Darunter „Heute“: jede Aufgabe einzeln mit rundem Haken (`dayTasks`), erledigte bleiben grün stehen und lassen sich durch nochmal Tippen zurücknehmen. „Samen aussäen“ als umrandeter Knopf, Abgeschlossenes zugeklappt wie bisher.
- Plan: Tage ohne Kästen, der gewählte Tag als dunkler Kreis, heute grün umrandet. Pflanzen als runde Bilder mit Wasserstand-Ring, runde Haken zum Gießen, Aussaat-Aufgaben von heute ebenfalls mit Haken. Unter „Heute“ ein Ausblick „Morgen: …“, der zum nächsten Tag springt. Oben steht, wie viele Aufgaben in den nächsten 7 Tagen anstehen.
- Entdecken: Suchfeld im Katalog (deutscher, wissenschaftlicher oder alter Name, ohne Akzente), Filter als umrandete Pillen (gewählt dunkel), Karten ohne Rahmen mit größerem Namen.
- Freunde: Freunde als Reihe runder Profilbilder mit Namen (wischbar), am Ende „Einladen“. Wartende Freunde mit gestricheltem Rand und „Wartet“ bzw. „Getrennt“. Stufe, Pflanzenzahl und Letztes stehen für Vorlesehilfen dabei. Neuigkeiten und „Du teilst“ ohne Kasten.
- Profil: Profilbild groß in der Mitte, Name als Titel, Stufe und EP darunter; Bearbeiten und Einstellungen oben rechts neben „Pflanzen“. Zahlen, Serie, Ziele und Steckbriefe ohne Kästen.

## Startseite ohne doppeltes „Heute“ (2.17.1)

- Ist nichts fällig, heißt der Titel „Alles versorgt“ und darunter steht nur „Als Nächstes: … morgen“. Der Satz „Heute ist nichts zu gießen.“ entfällt. Bei getrennten Reitern Drinnen/Draußen steht im leeren Reiter „Drinnen ist alles versorgt.“, solange im anderen etwas fällig ist.
- Kopf der Startseite: Datum steht neben Profilbild und Plus, der große Titel darunter über die volle Breite.

## Neues Aussehen „Fotos zuerst“, Teil 1: Startseite und Pflanzenseite (2.17.0)

- Farben: warmer heller Grund (#F5F3EE), dunkles Grün-Schwarz als Schrift, kräftigeres Grün (#2E7A4E), Sonnengelb für „heute“ (`--sun`), Koralle für überfällig. Dunkel: fast schwarzes Grün (#0D1310) mit hellem Grün (#7FD19C). Titel in Bricolage Grotesque 46 px.
- Startseite: oben das Datum klein, groß „Heute“ und „N Pflanzen brauchen Wasser“ (oder „Alles versorgt“; ohne Pflanzen bleibt „Pflanzen“). Fällige Pflanzen stehen als große Fotokarten zum Durchwischen da, mit Zustand (z. B. „2 Tage überfällig“) und einem runden Tropfen-Knopf, der Gießen für heute einträgt. Bei mehreren gibt es „Gießrunde starten“. Ist nichts fällig, steht dort „Heute ist nichts zu gießen“ und die nächste Pflanze.
- Neue Standardansicht „Kreise“ (`pflanzen.home` layout `rings`): jede Pflanze als rundes Foto, der Ring darum ist der Wasserstand (Grün voll, Blau bald, Gelb heute, Koralle überfällig, gestrichelt ohne Daten). Liste, Kacheln und Fensterbank bleiben wählbar, eine gespeicherte Wahl bleibt.
- „Als Nächstes“ und die Monatszahlen stehen ohne Kasten, nur mit Trennlinien.
- Pflanzenseite: Foto über die ganze Breite, läuft unten weich in den Hintergrund aus; Name und Art stehen auf dem Foto. Ohne Foto steht die Figur groß im Kopf. Zurück und Bearbeiten sind runde Glasknöpfe.
- Gießstand als Ring mit Tropfen, daneben groß der Zustand und die nächste Gießzeit; der breite Balken entfällt. Reiter Pflege, Gesundheit und Verlauf als unterstrichene Wörter. „Das Wichtigste“, Erdfeuchte-Vorhersage, Pflegewerte, Raumklima und Stufe ohne Kästen.

## Aussaat als eigener Reiter, tägliche Aufgaben (2.16.0)

- Leiste unten: Pflanzen, Aussaat, Entdecken, Plan, Freunde. „Profil“ ist kein Reiter mehr; man erreicht es über das Profilbild oben rechts auf „Pflanzen“ (Profil und Einstellungen haben „Zurück zu Pflanzen“, die Leiste bleibt sichtbar). Die Tour hat dafür eine vierte Karte „Dein Profil“, bisherige Nutzer sehen einmal einen Hinweis und ein kurzes Leuchten am Profilbild (`pflanzen.meHint`).
- Reiter „Aussaat“ (`#/sow`): laufende Aussaaten mit Phase, Tag, Samen-Stand und „Heute: …“, Knopf „Samen aussäen“, abgeschlossene zugeklappt. Ein Punkt am Reiter zeigt, dass heute etwas zu tun ist. Entdecken hat nur noch Katalog, Ideen und Listen (`?tab=sow` führt zum neuen Reiter), die Aussaat-Karte auf der Startseite entfällt.
- Daueraufgaben: Schritte wie „Täglich lüften“ oder „Erde feucht halten“ werden nicht mehr abgehakt. Sie zeigen einen Pfeilkreis und ein Schild („täglich“, „alle 2 Tage“) und haben „Heute erledigen“ (nochmal tippen nimmt es zurück). „x von y erledigt“ zählt nur einmalige Schritte. Der Kasten „Heute“ listet jede fällige Aufgabe einzeln; „Erledigt“ in der Liste hakt alles von heute ab; der Plan zeigt sie an den kommenden Tagen. Feucht-Aufgaben zählen auch als Feuchthalten.
- Neue Pläne markiert die KI selbst (`repeatDays`, `plan.routines`), ältere erkennt die App am Text (täglich, alle N Tage, feucht halten, regelmäßig).

## Wischen zum Schließen (2.15.1)

- Fenster von unten (Gießen, Pflege, Fragen, Begriffe, Samen usw.) schließen sich auch, wenn man sie nach unten wischt (js/swipe.js). Das Fenster folgt dem Finger; kurz gezogen springt es zurück, weit oder schnell gewischt schließt es wie „Abbrechen“ bzw. „Schließen“.
- Gezogen wird nur, wenn der Inhalt ganz oben steht. Ist das Fenster nach unten gescrollt, scrollt der Finger wie gewohnt. In Eingabefeldern startet kein Wischen.

## Jeder Samen einzeln (2.15.0)

- Aussaat: Abschnitt „Deine Samen“ mit einer Karte je Samen (bis 24). Anzahl festlegen, auch bei einer laufenden Aussaat, und mit Plus und Minus ändern. Minus nimmt nur unberührte liegende Samen vom Ende weg; nach dem Säen dazugekommene Samen merken sich ihr eigenes Datum.
- Je Samen: Zustand liegt noch, gekeimt oder weg, Datum, Foto und Notiz (`sw.seeds`: n, state waiting/up/gone/plant, upAt, goneAt, note, photoId, plantId, sownAt). Ältere Aussaaten mit Anzahl bekommen die Samen abgeleitet (`seedsOf`).
- Keimt der erste Samen in der Phase „Keimen lassen“, geht es mit dem Keimling weiter. Wird „Gekeimt“ zurückgenommen und keiner ist mehr gekeimt, geht es zurück zum Keimen. „Gekeimt!“ fragt, welche Samen aufgegangen sind. Nach der Keimzeit lassen sich die übrigen auf einmal als weg markieren; sind alle weg, bietet die App „Aussaat beenden“ an.
- Übernehmen: Auswahl der gekeimten Samen, je Samen eine Pflanze mit seinem Foto und seiner Notiz. Die Samen zeigen danach „Pflanze“ mit Link.
- Die KI-Fragen kennen jeden Samen mit Zustand und Notiz. Mehr als 24 Samen: wie bisher nur die Anzahl.
- Löschen einer Aussaat löscht keine Fotos mehr, die eine Pflanze noch nutzt.

## Fragen bei der Aussaat (2.14.1)

- Aussaat-Seite: unten rechts zwei Knöpfe nebeneinander, „Begriffe“ (hell) und „Fragen“. Das Fenster ist dasselbe wie auf der Pflanzenseite (js/ask.js, `openAsk` mit einem Ziel aus load, save, ask).
- Die KI kennt Samen, Anzahl, Plan mit allen Phasen, die aktuelle Phase, den Tag seit dem Säen, Keimung und das letzte Feuchthalten (`AI.askSowing`). Einsteiger bekommen kurze Antworten.
- Antworten bleiben bei der Aussaat (`qa`, steckt damit in der Datensicherung). Eigene Vorschläge: Erde, Schimmel, Umsetzen. Ohne Notiz-Funktion, die gibt es nur bei Pflanzen.

## Einsteiger und Profi, Reiter oben (2.14.0)

- Pflanzenseite: Die Reiter Pflege, Gesundheit und Verlauf stehen direkt unter Foto und Namen und kleben beim Scrollen oben (mit Foto unter dem kleinen Kopf). Wechselt man den Reiter, während sie kleben, beginnt der neue Bereich direkt darunter. Gießen-Karte, Merkmale, Nachsorge und Ableger stehen im Reiter Pflege.
- „Fragen“ ist kein Reiter mehr, sondern ein schwebender Knopf unten rechts. Er öffnet ein Fenster mit Eingabe, Vorschlägen und den gespeicherten Antworten; die Zahl am Knopf zählt sie.
- „Das Wichtigste“: höchstens drei kurze Sätze ganz oben in der Pflege. Neue Steckbriefe bringen sie von der KI mit (`keyPoints`), sonst leitet die App sie aus dem Steckbrief ab (Giftigkeit für den eigenen Haushalt, Wasserart, Heizung, Mindesttemperatur, Luftfeuchte).
- Ansicht Einsteiger oder Profi (`pflanzen.mode`, js/mode.js, Einstellungen → Ansicht). Einsteiger: Gießen ohne Abstand und Menge, nur Warnungen als Merkmale, Pflege kurz (Gießen, Licht, Düngen), keine Erdfeuchte-Vorhersage, kein Raumklima, keine Stufe; „Alles anzeigen“ zeigt für diese Pflanze alles. Die KI antwortet Einsteigern kurz. Profi: alles wie bisher.
- Wer die App schon nutzt, ist Profi. Neue Nutzer fragt die Tour auf der ersten Karte „Bist du neu bei Pflanzen?“; überspringen heißt Einsteiger.

## Freunde entfernen (2.13.1)

- Fehler behoben: Entfernte jemand einen Freund, tauchte er beim anderen oft wieder als „Wartet auf Bestätigung“ auf. Ursache war ein Wettlauf zwischen dem Abschied („bye“) und dem gleichzeitig verweigerten Zugriff: Der späte Rückruf speicherte den Freund zurück in die Liste. Jetzt speichern Rückrufe nur noch, solange der Eintrag dazugehört (`current`/`keep` in fb-adapter.js), und Änderungen an der Freundesliste laufen nacheinander (`friendsWrite` in share.js).
- Wartende Einträge lassen sich antippen. Die Seite sagt, worauf gewartet wird, und hat unten „… entfernen“. Ging eine Verbindung verloren (Zugriff verweigert, z. B. nach einem Umzug oder wenn der Abschied nie ankam), steht in der Liste „Gerade nicht verbunden“.
- Entfernen geht sofort auf dem iPhone; Abschied und Aufräumen auf dem Server laufen im Hintergrund. Ohne Netz hängt nichts mehr.

## Drinnen und Draußen (2.13.0)

- Jede Pflanze steht drinnen oder draußen (Formular, Foto-Erkennung, Liste einfügen; Feld „Standort“). Draußen kann sie „überdacht“ sein.
- Startseite: Gibt es beides, zwei Reiter „Drinnen“ und „Draußen“ mit Anzahl und einem Punkt, wenn im anderen Reiter etwas fällig ist. Der zuletzt gewählte Reiter bleibt. Die Gießrunde gilt für den Reiter (`#/round?where=in|out`). In den Einstellungen unter Darstellung lässt sich alles zu einer Liste zusammenlegen (`pflanzen.split`).
- Regen: Draußen und nicht überdacht zählt ein Tag mit mindestens 5 mm Regen als Gießen (aus den Open-Meteo-Tageswerten, nur mit festgelegtem Ort). Die Pflanzenseite sagt dann z. B. „zuletzt Regen gestern (8 mm)“. Aus Regen lernt die Erdfeuchte-Vorhersage nichts.
- Frost: Die App lädt jetzt auch die Tiefsttemperatur. Fällt sie in den nächsten drei Nächten unter das, was die Art verträgt (`tempMinC`, sonst 0 °C), erscheint ganz oben eine Warnung und auf der Pflanzenseite ein Merkmal.
- Die Erdfeuchte-Vorhersage rechnet draußen mit voller Sonne und ohne Heizperiode; die KI erfährt, dass eine Pflanze draußen steht.

## Sorte und Liste einfügen (2.12.0)

- Sorte: Jede Pflanze kann eine Sorte haben (Formular und Foto-Erkennung, Feld „Sorte“). Angezeigt wird sie hinter der Art in deutschen einfachen Anführungszeichen, z. B. „Heidelbeere ‚Bluecrop‘“, aber nicht doppelt, wenn sie schon im Namen steht. Die KI bekommt die Sorte bei Ratschlägen mit, Freunde sehen sie bei geteilten Pflanzen.
- Liste einfügen (`#/plant/list`, `?to=wish` für die Wunschliste): Namen eine pro Zeile oder mit Kommas, „2x“ legt mehrere an. Mit KI-Schlüssel erkennt eine einzige Anfrage alle Zeilen (Art, botanischer Name, Sorte, Sicherheit). Danach eine Prüfliste: Unsichere Zeilen sind markiert, Nicht-Pflanzen ohne Haken. Ohne Schlüssel werden die Namen übernommen. Erreichbar über „Viele Pflanzen auf einmal? Liste einfügen“ beim Hinzufügen und auf der Wunschliste.
- Steckbrief fehlt: Arten aus einer Liste haben noch keine Pflegewerte (`incomplete`). Ihre Pflanzen stehen auf der Startseite in einer eigenen Gruppe, erinnern nicht ans Gießen, tauchen nicht im Plan, in der Gießrunde oder bei den Aufgaben auf. Ergänzen per Knopf „… Steckbriefe mit KI ergänzen“ (eine Art nach der anderen, bei erschöpftem Kontingent Pause) oder selbst über „Art bearbeiten“; wer Gießwerte einträgt, macht den Steckbrief vollständig.

## Freunde neu aufgebaut (2.11.0)

- Keine Reiter mehr. Die Seite „Freunde“ zeigt von oben nach unten: die Karte „Teilen einrichten“ (nur solange du nichts teilst), deine Freundesliste, „Neu bei deinen Freunden“, „Dein Teilen“ und die Knöpfe Einladen und Annehmen. Das Zahnrad oben ist weg, „Dein Teilen“ führt zu den Einstellungen.
- Neuigkeiten statt Aktivitäten: nur neue Pflanzen und neue Fotos, dazu Reaktionen darauf. Mehrere Fotos einer Person am selben Tag sind ein Eintrag mit kleinen Bildern. Anfangs 5 Einträge, „Mehr anzeigen“ holt weitere. Gießen, Düngen und Stufen erscheinen dort nicht mehr; was ein Freund zuletzt gemacht hat, steht klein in der Freundesliste. Der Punkt am Reiter zählt nur Neuigkeiten.
- Kürzer (2.11.1): Einladen und Annehmen als runde Knöpfe oben, „Teilen einrichten“ als schmaler Hinweis, höchstens 3 Neuigkeiten mit Herz neben der Uhrzeit und „Alle“ zur Seite `#/friends/news`, „Du teilst“ als eine Zeile zu den Teilen-Einstellungen. Mit ein paar Freunden passt die Seite etwa auf einen Bildschirm.
- Profil eines Freundes: Der Kasten „Was … von dir sieht“ ist aus der Mitte verschwunden. Ganz unten steht die Zeile „… sieht von dir“ mit einer Kurzfassung; sie öffnet ein Fenster mit den fünf Möglichkeiten und „So sieht … dich“. Unter „Neu“ stehen nur Neuigkeiten.

## Katalog und Beispielfotos (2.9.13)

Unter „Entdecken“ gibt es einen Katalog mit 48 beliebten Zimmerpflanzen (`js/catalog.js`): Licht, Gießen, Pflegeaufwand, hängend oder aufrecht und Giftigkeit für Katzen und Hunde nach gängigen Listen wie der ASPCA. Filter: Pflegeleicht, Ungiftig für Tiere, Wenig Licht, Verzeiht Vergessen, Hängend. Mit Haustieren im Haushalt ist „Ungiftig für Tiere“ vorgewählt.

Fotos für Katalog, KI-Ideen und Wunschliste lädt `js/plantphotos.js` direkt vom iPhone: zuerst das Titelbild des Wikipedia-Artikels (de, dann en) mit Urheber und Lizenz von Wikimedia Commons, sonst ein Foto von iNaturalist. Genommen werden nur freie Lizenzen (Creative Commons, gemeinfrei). Urheber und Lizenz stehen in der Ansicht einer Pflanze. Wikipedia bzw. iNaturalist erfahren dabei, nach welcher Art gesucht wird, sonst nichts. Die Fundstellen merkt sich die App im Browser-Speicher. Seit 2.9.14 werden Wikimedia-Vorschaubilder nur in der Standardgröße 500 px angefordert (andere Größen lehnt Wikimedia beim direkten Laden ab). Lädt ein Bild trotzdem nicht, springt die andere Quelle ein. Bei „zu viele Anfragen“ oder ohne Netz merkt sich die App keinen Fehltreffer. Der Katalog lässt sich sortieren: Beliebt, A bis Z, Pflegeleicht zuerst. Seit 2.9.15: Wikipedia hängt an Bildadressen Parameter an (`?utm_source=…`), die beim Dateinamen abgeschnitten werden; bei iNaturalist wird, wenn das Titelbild nicht frei ist, ein frei lizenziertes Foto der Art gesucht. Im echten Browser geprüft: alle 48 Katalogpflanzen haben ein Foto (44 Wikimedia Commons, 4 iNaturalist).

## Neue Version veröffentlichen

Bei jeder Änderung an der App die Versionsnummer an drei Stellen gleich erhöhen:
`APP_VERSION` in `js/app.js`, `version.json` und `CACHE` in `sw.js`.

Kommt ein neues Modul unter `js/` dazu, gehört es in die Liste `ASSETS` in `sw.js` (offline verfügbar)
und als `<link rel="modulepreload">` in `index.html` (wird beim Start gleich mitgeladen).

## Geplante Phasen

1. Grundversion ✓
2. KI-Erkennung mit Pflegeprofil und Gesundheitscheck ✓
3. Kalender-Erinnerungen und Datensicherung ✓
4. Push-Benachrichtigungen (entfällt, ersetzt durch Kalender-Erinnerung)
5. Pflegekalender: Düngen, Umtopfen, Ableger, KI-Check bei jedem Gieß-Foto ✓
6. Feinschliff ✓ (Version 1.0.0)

## Profil, Level und Abzeichen

- Oben auf der Startseite: dein Profil mit Bild, Gärtner-Level und Erfahrungspunkten (EP). Tipp darauf für die Profilseite.
- Jede Pflanze hat ein eigenes Level. Gute Pflege (pünktlich gießen, Checks, Düngen in der Saison) bringt EP, schlechte Pflege (viel zu früh oder zu spät gießen, Düngen in der Ruhezeit, Verschlechterung der Gesundheit) kostet EP.
- Wird eine gesunde Pflanze krank, bekommt sie nur halbe EP, bei „Kritisch“ ein Viertel, bis ein Check sie wieder als gesund zeigt. Kein Abzug, wenn sie schon krank ankam oder in den 4 Wochen nach Umtopfen oder Umzug schwächelt. Umtopfen bringt immer +20.
- Die Steckbriefe der Arten stehen im Profil unter „Sammlung“.
- 14 Abzeichen. Alles wird aus den Pflegeeinträgen berechnet, auch rückwirkend.

## Spiel-Funktionen (ab 1.6.0)

- **Pflanzenfiguren:** Jede Pflanze ohne Foto erscheint als gezeichnete Figur, die mit ihrem Level wächst (neue Triebe ab Stufe 4 und 7, Blüten ab Stufe 6). Kranke Pflanzen lassen die Blätter hängen.
- **Serie:** Wochen am Stück, in denen keine Pflanze überfällig war. +10 EP pro Woche, alle 4 Wochen +25 extra.
- **Seltene Abzeichen:** 8 versteckte Abzeichen, die erst sichtbar werden, wenn man sie hat.
- **Titel und Rahmen:** Über Level, Abzeichen und Serien freigeschaltet, im Profil unter „Bearbeiten“ wählbar.
- **Aufgaben:** Nur wenn sie anstehen (Fortschrittsfoto monatlich, Check alle 30 Tage, Abstauben alle 4 Wochen, Düngen nur in der Saison). +10 EP Bonus.
- Neue Pflege-Einträge: Abstauben und Blüte.
- **Pflanzen-Album (ab 1.7.0):** Sammelkarte pro Art (nummeriert nach Reihenfolge), Silhouetten für Wünsche aus „Entdecken“. Karten glänzen ab Stufe 5, golden ab Stufe 10. Im Profil oder unter #/album.

## Darstellung (ab 1.8.0)

- Neuer Name **Pflanzpate** und neues Icon (Trieb mit Herz aus zwei Blättern). Für das neue Icon die App einmal neu zum Home-Bildschirm hinzufügen.
- Profil ist ein eigener Tab, die Einstellungen sind über das Zahnrad im Profil erreichbar.
- Profil → Zahnrad → Darstellung: Modus, 5 Akzentfarben (Moos, Ozean, Terrakotta, Lavendel, Nacht), Schriftgröße, Saison-Look (im Winter Schneeflocken), Startseite zusammenstellen.
- Feier-Animation mit fallenden Blättern bei Aufstieg, Abzeichen und neuer Album-Karte (aus bei „Bewegung reduzieren“).

## Gießmenge (ab 1.9.0)

- Jede Pflanze zeigt, wie viel Wasser pro Gießgang (Pflanzenseite, Gießen-Fenster, Gießrunde mit Gesamtmenge).
- Grundschätzung ohne KI aus Topfgröße, Material, Art, Platz und Jahreszeit. Bei neuen Pflanzen schätzt die KI mit, bestehende über „Bearbeiten → Gießmenge → Von der KI schätzen lassen“. Eigene Werte haben Vorrang.
- Selbstbewässerungstöpfe: „Reservoir auffüllen“. Ableger im Wasser: „Wasser wechseln“. Nach dem Umtopfen in einen anderen Topf wird die KI-Menge verworfen und neu geschätzt.

## Genauere Bestimmung (ab 1.10.0)

- Beim Anlegen per Foto optional bis zu drei Zusatzfotos: Blatt nah, Unterseite oder Stiel, Blüte oder Frucht. Gemini bekommt alle Fotos beschriftet in einer Anfrage.
- Die KI beschreibt zuerst die sichtbaren Merkmale und begründet, erst dann legt sie sich fest („Woran die KI das erkennt“). Alternativen zeigen, woran man sie unterscheidet.
- Ist die KI unter 70 % sicher, stellt sie bis zu drei Rückfragen zum Antippen und bittet bei Bedarf um ein bestimmtes Zusatzfoto. Danach bestimmt sie einmal neu.

## Digitaler Zwilling (ab 2.0.0)

- Pro Pflanze ein Erdfeuchte-Modell (0 = knochentrocken, 1 = frisch gegossen). Der Gießpunkt ist „obere Erde trocken“ (30 %). Ohne Wetter und ohne Rückmeldung entspricht es genau dem festen Gießabstand.
- Wetter: Sonnenstunden und Höchsttemperatur von Open-Meteo (kostenlos, ohne Konto), relativ zum Mittel der umliegenden 30 Tage. Wirkung je nach Fensterseite und Abstand, Temperatur vor allem außerhalb der Heizzeit. Ort unter Einstellungen → Vorhersage und Wetter, auf etwa 1 km gerundet.
- Lernen: Rückmeldung beim Gießen („noch feucht“, „oben trocken“, „knochentrocken“) und „Noch feucht“ ohne Gießen. Daraus ein Faktor pro Pflanze, bei jedem Aufruf aus allen Einträgen neu berechnet.
- Fälligkeit, Plan, Gießrunde, Statistik und EP nutzen die Vorhersage. Wer früher gießt und „trocken“ meldet, bekommt keinen Abzug.
- Abschaltbar: dann wieder feste Abstände.

## Leistung (ab 2.0.2)

- Belastungstest mit 33 Pflanzen, rund 2.500 Einträgen, 185 Fotos und 400 Tagen Wetter, CPU 4-fach gedrosselt: alle Seiten unter etwa 150 ms.
- Die Datenbank zählt jede Änderung (`versions` in db.js). `loadAll`, Level-Berechnung und Vorschaubilder werden wiederverwendet, bis sich etwas ändert. Gelesene Objekte nur lesen; zum Ändern immer frisch mit `db.get` holen.

## Fensterbank und Sammelkarten (ab 2.1.0)

- Startseite, dritte Ansicht „Fensterbank“: pro Raum ein gezeichnetes Fenster (Fensterseite = häufigste Seite der Pflanzen im Raum). Himmel nach Tageszeit (grobe Sonnenauf- und -untergangszeiten für Deutschland), Bewölkung, Regen und Schnee aus dem Wetter von heute, Sonne nur, wenn sie zur Fensterseite und Uhrzeit passt. Pflanzen als Figuren, Durst-Zeichen bei fälligen, Tipp öffnet die Pflanze. Viele Pflanzen: seitlich wischen.
- Wetter lädt dafür zusätzlich Niederschlag und Schneefall.
- Album: Karten drehen sich per Tipp um. Rückseite mit Typ (Sonnen-, Schatten-, Wüsten-, Dschungel-, Wasser-Typ, Allrounder), Werten 1 bis 5 (Durst, Lichthunger, Wärmebedarf, Luftfeuchte, Pflegeleicht) aus dem Steckbrief, Giftigkeit und eigenen Zahlen.

## Feinschliff (2.2.0)

- Startseite: Gießrunde-Knopf als eigenes Element ganz oben (in den Einstellungen verschiebbar), Monatskarte nur noch für Saison-Themen (Fortschrittsfoto steht bei den Aufgaben), ruhigere Monatskarte.
- Pflanzenseite: Termin in einer Zeile, Abstand und Menge als Plaketten; Vorhersage-Karte ohne doppelten Termin.
- Figuren statt Buchstaben im Plan und in der Artenliste, eigenes Fensterbank-Symbol, aktiver Tab hinterlegt, weiches Einblenden beim Seitenwechsel.
- Behoben: Schatten der Tab-Leiste im hellen Modus, Silbentrennung in der Statistik, Monatsbalken im Dunkelmodus.

## Ableger-Anleitung (2.3.0)

- „Ableger machen“ auf der Pflanzenseite öffnet eine Anleitung für Anfänger: Methode, wie gut es bei der Art klappt (auch ehrlich „kaum“), beste Zeit, Material zum Abhaken, Begriffe wie Knoten einfach erklärt, 4 bis 8 Schritte zum Abhaken, typische Fehler und wie es nach dem Schneiden weitergeht.
- Die KI schreibt die Anleitung einmal pro Art; sie wird in der Art gespeichert, ist danach offline da und steckt in der Datensicherung. „Neu schreiben lassen“ erstellt sie neu.
- Abgehakte Schritte bleiben auf dem Gerät gespeichert, bis der Ableger eingetragen ist.
- „Ableger eintragen“ wählt Wasser oder Erde passend zur Anleitung vor. Die Ableger-Karte zeigt danach Tipps passend zur Art statt allgemeiner Hinweise.
- Ohne KI-Schlüssel zeigt die Seite die Kurzinfo aus dem Steckbrief und den Weg zur Einrichtung.

## Aussaat (2.4.0)

- Neue Abteilung „Aussaat“: über den Plus-Knopf (Umschalter „Pflanze | Samen“) oder im Entdecken-Tab. Foto von Samen oder Samentüte, optional Rückseite, Name und Anzahl.
- Die KI erkennt die Samen (bei Unsicherheit mit Vorschlägen oder eigenem Namen) und schreibt einen Plan in Phasen: Vorbereiten, Aussäen, Keimen, Keimlinge pflegen, Pikieren, Eintopfen. Jede Phase hat Schritte zum Abhaken, Fachbegriffe werden einfach erklärt, der Plan berücksichtigt den aktuellen Monat.
- Nach „Gesät!“ zählt die App die Tage, erinnert ans Feuchthalten (auf der Startseite und auf der Aussaat-Seite), zeigt das Keimfenster und hilft, wenn nach der üblichen Zeit nichts keimt (warten oder aufgeben, später „Nochmal säen“).
- „Gekeimt!“ hält Anzahl, Datum und Foto fest. Am Ende „Als Pflanze übernehmen“: Die KI legt die Art mit Pflegeplan an, auf Wunsch mehrere nummerierte Pflanzen.
- EP: gesät +10, gekeimt +40, als Pflanze übernommen +20. Neues Abzeichen „Aus dem Samen“ und ein verstecktes.
- Gespeichert im meta-Store („sowings“), damit automatisch in der Datensicherung.

## Tastatur (2.4.1)

- Beim Tippen auf dem iPhone springt die Seite hinter einem offenen Fenster nicht mehr nach unten; das Fenster rückt über die Tastatur, das Feld bleibt über den Knöpfen sichtbar.
- Auf normalen Seiten wird ein Feld, das unter der Tastatur verschwinden würde, in den sichtbaren Bereich geholt.

## Namen und Begriffe (2.4.2)

- Aussaat: Wer einen botanischen Namen eintippt, bekommt den deutschen Namen als Titel und den botanischen darunter. Ältere Aussaaten mit nur botanischem Namen holen den deutschen Namen einmal nach.
- Begriffe stehen nicht mehr ganz unten, sondern hinter einem schwebenden Knopf „Begriffe“, der ein Fenster zum Auf- und Zuklappen öffnet (Aussaat und Ableger-Anleitung).
- Seitenwechsel blendet nur noch weich ein, ohne Verschieben, damit schwebende Knöpfe nicht springen.

## Raumklima (2.5.0)

- Pro Raum Luftfeuchte und Temperatur eintragen, im Pflege-Tab jeder Pflanze. Gilt für alle Pflanzen im selben Raum; Pflanzen ohne Raum bekommen den Raum gleich mit.
- „Messgerät fotografieren“: Die KI liest Luftfeuchte und Temperatur vom Display ab, die Werte lassen sich vor dem Speichern prüfen.
- Abgleich mit dem Bedarf der Art (Luftfeuchte und Mindesttemperatur) mit kurzen Tipps; ältere Messungen bleiben als Verlauf, nach etwa fünf Wochen erinnert die Karte ans Nachmessen.
- Die KI bekommt das Raumklima bei Ratschlägen, Fragen und der Gießmenge mitgeliefert.
- Erdfeuchte-Vorhersage: feuchte, kühle Luft trocknet die Erde etwas langsamer, trockene, warme Luft etwas schneller (gedämpft über das Sättigungsdefizit der Luft).
- Bei Räumen auf der Startseite (Sortierung nach Raum und Fensterbank-Ansicht) steht die letzte Luftfeuchte.

## Aussaat-Timer (2.5.1)

- Schritte mit Wartezeit (z. B. „48 Stunden vorquellen“) bekommen den Knopf „Erledigt, Timer starten“. Die Startzeit lässt sich zurückstellen, falls der Samen schon früher ins Wasser kam.
- Der Countdown läuft auf der Aussaat-Seite und in der Aussaat-Karte der Startseite. Ist die Zeit um, wird der Schritt abgehakt und die Startseite zeigt „48 Std. sind um, jetzt: …“, bis die Aussaat geöffnet wurde.
- „Erinnerung aufs Handy“ legt einen Kalendertermin mit Hinweis zur Endzeit an (ohne Server, über den iPhone-Kalender).
- Neue Pläne bekommen die Wartezeit von der KI (waitHours); ältere Pläne werden aus dem Schritttext gelesen („alle 24 Stunden“ zählt nicht als Wartezeit).

## Eingewöhnung (2.6.0)

- Beim Eintragen gibt es unter „Gießen“ zwei Wege: „Ich weiß, wann“ (Datum wie bisher) oder „Frisch gekauft“. Bei „Frisch gekauft“ fragt die App nach der Fingerprobe: trocken, leicht feucht oder nass.
- Trocken: Die Pflanze wird gleich gegossen, das Gießen steht für heute drin. Leicht feucht oder nass: Die App setzt einen geschätzten Gießstand, damit die Pflanze nicht fälschlich unter „Heute gießen“ landet. Der Schätzwert bringt keine EP, zählt nicht in der Statistik und der Zwilling lernt nichts daraus.
- Dazu kommt ein Plan für die ersten Wochen zum Abhaken: Platz finden, Schädlingskontrollen, Umtopfen (früher, wenn unten Wurzeln herauswachsen) und ab wann gedüngt werden darf. Mit KI-Schlüssel schreibt die KI ihn passend zu Art, Platz, Raumklima und Jahreszeit, sonst gibt es einen allgemeinen Plan.
- Der Plan steht auf der Pflanzenseite, als Karte „Eingewöhnung“ auf der Startseite (abschaltbar) und im Plan-Reiter. Eingetragenes Umtopfen hakt den Umtopf-Schritt von selbst ab.
- In den ersten vier Wochen gibt es keine Düngen-Aufgabe, und eine Verschlechterung beim Gesundheitscheck kostet keine EP.
- Schon eingetragene Pflanzen (bis 30 Tage alt) bekommen auf der Pflanzenseite den Knopf „Frisch gekauft? Eingewöhnung starten“.
- 2.6.1: „Seit … bei dir“ zählt ab dem Eintragen oder dem Kaufdatum, nicht ab dem geschätzten Gießstand.
- 2.6.2: Zusatzfotos beim Bestimmen (Blatt, Unterseite, Blüte) ersetzen nicht mehr das Hauptfoto. Vorher wurde das letzte Zusatzfoto zum Titelbild.

## Durchsicht (2.6.3)

- Schneller Start bei schlechtem Netz: Antwortet das Netz beim Öffnen nicht innerhalb von 2,5 Sekunden, startet die App aus dem Zwischenspeicher, komplett aus einem Stand. Vorher konnte das bei schwachem Empfang bis zu einer Minute dauern. „Jetzt laden“ beim Update-Hinweis wartet dagegen immer auf das Netz.
- Alle Module werden beim Start parallel geladen (`modulepreload`), statt Ebene für Ebene.
- Aufgeräumt: ungenutzte Funktionen und rund 4 KB ungenutztes CSS entfernt.
- Knopfreihen brechen auf kleinen iPhones und bei großer Schrift um, statt über den Rand zu ragen. Die Sammelkarten im Album werden dann schmaler statt sich zu überlappen.
- „Im Monat“ und die Saison-Termine folgen jetzt denselben Regeln wie die Aufgaben: keine Düngung kurz nach dem Umtopfen, Eintopfen oder Kauf, kein „Umtopfen prüfen“ für gerade umgetopfte Pflanzen, keine Termine für Ableger im Wasser.
- Eingetopfte Ableger und aus der Aussaat übernommene Pflanzen gelten 4 Wochen als frisch eingetopft: keine Düngen-Aufgabe, kein EP-Abzug bei schwächelnder Gesundheit.
- Die KI erfährt bei Fragen und Pflege-Auswertungen, dass eine Pflanze frisch gekauft ist, und sieht geschätzte Gießstände nicht mehr als echtes Gießen. Rückmeldungen zur Erde („noch feucht“, „knochentrocken“) gehen jetzt mit in den Verlauf für die KI.
- Wunschliste: „Gekauft“ öffnet das Hinzufügen mit „Frisch gekauft“ vorgewählt.
- Das Feld „Standort“ heißt jetzt „Raum“, denn danach richten sich Raumklima und die Sortierung nach Räumen. Fenster und Abstand haben eigene Felder.
- Datensicherung: Aussaaten, Wunsch- und Einkaufsliste und Raumklima werden beim Import Eintrag für Eintrag zusammengeführt, statt die vorhandenen zu ersetzen.
- Die Anleitung beim ersten Start erwähnt jetzt Aussaat, Eingewöhnung, Raumklima und Ableger-Anleitung.

## Neu in 2.7.0

- **Titelbild wählen:** Unter „Fotos“ auf „Titelbild“ tippen und ein Foto aussuchen. Die anderen Fotos bleiben erhalten. Neue Fortschrittsfotos lassen sich direkt als Titelbild setzen.
- **Haushalt:** Unter „Einstellungen“ angeben, ob Kinder, Katzen, Hunde oder andere Tiere mit im Haushalt leben. Die App warnt dann beim Scannen und auf der Pflanzenseite bei giftigen Pflanzen, „Entdecken“ schlägt nur ungiftige vor, und die KI achtet bei Antworten darauf.
- **Plan vollständig:** Im Plan-Reiter stehen jetzt auch Aussaat-Pflege, laufende Timer, das Keimfenster und die Aufgaben (Düngen, Gesundheitscheck, Fortschrittsfoto, Abstauben), zusammengefasst pro Tag.
- **Eingewöhnung im Kalender:** Die offenen Schritte lassen sich als Termine mit Erinnerung in den iPhone-Kalender übernehmen, zur Uhrzeit der Gieß-Erinnerung.
- **Archiv statt Löschen:** Unter „Bearbeiten“ eine eingegangene oder abgegebene Pflanze ins Archiv legen. Verlauf, Fotos und EP bleiben, Gießen, Aufgaben und Erinnerungen ruhen. Das Archiv steht unten auf der Startseite, zurückholen geht auf der Pflanzenseite.
- **Einstellungen in der Sicherung:** Farben, Startseite, Wetter-Ort, Gieß-Erinnerung und Haushalt kommen mit in die Sicherungsdatei, der KI-Schlüssel nicht. Beim Import auf einem neuen Gerät ist damit alles gleich eingerichtet.
- **EP für die Eingewöhnung:** +5 EP pro abgehaktem Schritt, +20 EP, wenn alle Schritte geschafft sind. In den ersten vier Wochen nach dem Kauf wird nicht gedüngt, auch wenn der Plan schon abgehakt ist.
- 2.7.1: Aussaat-Timer mit Spanne. Nennt die Anleitung zum Beispiel „24 bis 48 Stunden“, wählst du beim Start 24, 36 oder 48 Stunden oder trägst eine eigene Dauer ein. Laufende Timer lassen sich über „Dauer ändern“ anpassen, abgelaufene über „Timer verlängern“.

## Freunde (2.8.0)

Neuer Reiter „Freunde“. Er ist so gebaut, dass später ein Server dazukommen kann, ohne dass sich an der Oberfläche etwas ändert. Solange keiner eingerichtet ist, legst du dort fest, was du teilen möchtest, und siehst dir an, wie es für andere aussieht.

- **Teilen:** Am Anfang ist alles aus. Beim Einschalten: alle Pflanzen oder erst mal keine. Danach pro Pflanze, im Formular oder unter „Teilen“. Wählbar: Fotos (alle, nur Titelbild, ausgewählte, keine), Pflege-Verlauf, Pflegezustand, Raumnamen, Archiv. Ausgewählte Fotos markierst du in der Fotogalerie unter „Für Freunde“. „So sehen dich Freunde“ zeigt genau, was sichtbar wäre.
- **Immer privat:** KI-Schlüssel, Ort und Wetter, Haushalt, Notizen, KI-Fragen und Antworten, Raumklima, Gießmengen und Topfangaben. Diese Daten kommen im geteilten Stand gar nicht vor.
- **Mit Server (vorbereitet):** Aktivitäten mit Reaktionen, Freundesliste, Profile, Pflanzenseiten mit Fotoverlauf und Giftigkeitshinweis für den eigenen Haushalt, „Will ich auch“ für die Wunschliste, Einladen per Link und QR-Code, Startseiten-Karte und Zähler am Reiter, Live-Aktualisierung.
- **Kein Konto:** Eine zufällige Kennung steckt in der Datensicherung.
- 2.8.1: Die Vorschau mit ausgedachten Beispiel-Freunden ist wieder entfernt.

### Server anbinden

- `js/share.js` baut aus den eigenen Daten den geteilten Stand (Format-Version 1): Profil, freigegebene Pflanzen, Aktivitäten der letzten 30 Tage und Verweise auf die freigegebenen Fotos.
- `js/social.js` ist die einzige Stelle, die mit einem Server spricht. Ein Server wird mit `registerServer(typ, …)` angemeldet und über `meta 'social' → server` gewählt. Die nötigen Methoden stehen oben in der Datei: verbinden, eigenen Stand hochladen, Stände der Freunde, Reaktionen, Einladungen, Freund entfernen, alles löschen, Foto-Adressen.

## Freunde über Firebase (2.9.0)

- **Server:** Firebase-Projekt „pflanzpate“ (Firestore in europe-west1, Belgien, anonyme Anmeldung) im kostenlosen Spark-Tarif. Die Zugangsdaten stehen in `js/firebase-config.js`. Sie sind bei Firebase öffentlich gedacht. Solange dort `null` steht, gibt es keinen Server.
- **Verschlüsselt:** Geteilter Stand, Fotos (auf höchstens 900 Pixel verkleinert) und Reaktionen werden auf dem iPhone mit AES-GCM verschlüsselt (`js/crypto.js`). Den Schlüssel bekommen Freunde über die Einladung. Firebase sieht nur Zeichensalat, zufällige Kennungen und wer mit wem verbunden ist.
- **Einladen:** Code mit 8 Zeichen, als Link (WhatsApp), QR-Code oder zum Ansagen, 7 Tage gültig, für mehrere Freunde. Die Einladung liegt mit dem Code verschlüsselt auf dem Server. Wer annimmt, schickt seinen eigenen Schlüssel verschlüsselt zurück (ECDH). Ist die App des Einladenden offen, sind beide sofort verbunden, sonst beim nächsten Öffnen.
- **iPhone:** Links aus WhatsApp öffnen Safari, nicht die App vom Home-Bildschirm. Die Einladungsseite zeigt, wer einlädt, und hat den Knopf „In Pflanzpate annehmen“: Er kopiert die Einladung und öffnet ab iOS 26 die installierte App (`webapp://`). In der App tippt man unter „Freunde“ auf „Einladung annehmen“, iOS fragt „Einsetzen?“, und die App zeigt sofort, von wem die Einladung ist. Wer Pflanzpate noch nicht hat, kann gleich im Browser annehmen. Auf Android öffnet der Link die App direkt.
- **QR-Code scannen (2.9.2):** „Einladung annehmen“ → „QR-Code scannen“ nutzt die Kamera (Rückkamera, liest jsQR). Ohne Kamera-Erlaubnis geht ein Foto vom QR-Code.
- **Erst prüfen, dann annehmen (2.9.2):** Vor dem Verbinden entschlüsselt die App die Einladung und zeigt den Namen. Der Name im Link (`&n=`) dient nur der Anzeige auf der Einladungsseite.
- **Pflanzennamen (2.9.3):** Freunde sehen die Art und den lateinischen Namen, zum Beispiel „Marante, Maranta leuconeura“. Eigene Namen wie „Omas Monstera“ zeigt die App nur, wenn man unter „Teilen“ den Schalter „Eigene Pflanzennamen“ einschaltet (ab Werk aus).
- **Sicherung nach neuen Freunden (2.9.4):** Beim ersten Freund fragt die App einmal, ob du jetzt sicherst. Danach zeigt die Startseite einen Hinweis, solange neue Freunde noch nicht in der Sicherung sind. In der Sicherung stecken Schlüssel und Freundesliste.
- **Pflanze im Mittelpunkt (2.9.5):** Die App sucht auf jedem Foto die grünen Bereiche (`js/focus.js`, ohne KI) und schneidet Rahmen um die Pflanze herum zu statt um die Bildmitte, in der eigenen Pflanzenliste und bei Freunden. Der Mittelpunkt wird mitgeteilt. In den Aktivitäten sind Fotos hochkant, auf der Pflanzenseite eines Freundes ist das ganze Foto zu sehen.
- **Profil immer sichtbar (2.9.6):** Name, Profilbild und Rahmen sehen verbundene Freunde auch dann, wenn das Teilen aus ist. Pflanzen, Fotos und Aktivitäten erst mit eingeschaltetem Teilen. Ist es aus, zeigt der Freundesbereich oben einen deutlichen Hinweis, der direkt zum Einschalten führt.
- **Ohne Flackern (2.9.7):** Reagieren ändert nur die Reaktionszeile, der Rest der Seite bleibt stehen. Fotos von Freunden, die schon auf dem iPhone liegen, erscheinen sofort. Nur neu geladene Fotos blenden kurz ein.
- **Aufgeräumte Aktivitäten (2.9.8):** Pro Freund und Tag wird Pflege (gießen, düngen, umtopfen) eine Zeile, mehrere Fotos ein Eintrag mit kleinen Bildern, mehrere Reaktionen auf dich eine Zeile. Unter „Alle“ höchstens 3 Einträge pro Freund und Tag, der Rest hinter „+2 weitere von …“. Filter oben: Alle, Neues & Fotos, Pflege. „Einzeln ansehen“ klappt die einzelnen Einträge auf.
- **Teilen pro Freund (2.9.9):** Auf der Seite eines Freundes legst du fest, was er von dir sieht: wie Grundeinstellung, Alles, Nur das Wichtigste, Eigene Auswahl oder Nichts (nur Name und Profilbild). „So sieht Lena dich“ zeigt die Vorschau. Technisch bekommt jeder Freund einen eigenen Stand unter `users/{uid}/for/{seineUid}`, nur für ihn lesbar (ECDH). Jedes Foto hat einen eigenen Schlüssel, abgeleitet aus einem Geheimnis, das das iPhone nie verlässt. Ein Freund bekommt nur die Schlüssel der Fotos, die er sehen darf. Der alte gemeinsame Stand im Hauptdokument wird abgeschaltet. Die Firestore-Regeln haben dafür den Abschnitt `match /for/{fid}`.
- **Zurück, wo man herkam (2.9.10):** Der Zurück-Pfeil auf Freundesseiten führt dorthin zurück, von wo man kam (Aktivitäten, Person, Startseite), samt Scrollstand, statt immer ins Profil.
- **Teilen-Seite neu gestaltet (2.9.11):** Oben eine Karte mit Hauptschalter, kleinem Pflanzenstapel und „So sehen dich Freunde“. Fotos als vier Auswahlkarten, die übrigen Einstellungen als Kacheln (Sichtbar/Privat), Pflanzen als Bildraster mit Häkchen (erst 12, dann „Alle zeigen“), Freunde mit eigener Einstellung als Liste mit Stufe, „Bleibt immer privat“ als Chips. Die eigene Auswahl für einen Freund nutzt dieselben Kacheln.
- **Namen und Erklärung (2.9.12):** Wer noch keinen Namen hat, wird vor dem Einladen oder Annehmen nach seinem Namen gefragt. Schon verbundene Nutzer ohne Namen sehen im Freundesbereich den Hinweis „Deine Freunde sehen dich als ‚Ohne Namen‘“. Die Teilen-Seite erklärt beim ersten Öffnen in drei Schritten, wie Teilen funktioniert, danach über „So funktioniert's“.
- **Neues iPhone:** Mit eingespielter Datensicherung meldet sich die App mit ihrem Schlüssel bei allen Freunden zurück und bekommt neue Zugriffsrechte. Die Sicherungsdatei enthält dafür die eigenen Schlüssel, also gut aufbewahren.
- **Entfernen und Löschen:** Entfernen beendet die Freundschaft auf beiden Seiten. „Geteilte Daten löschen“ löscht alles vom Server und beendet alle Freundschaften.
- **Regeln:** `firestore.rules` in der Firebase-Konsole unter Firestore → Regeln einfügen. Jeder ändert nur seine eigenen Daten, lesen dürfen nur Freunde. Für Tests gibt es einen Nachbau von Firestore samt Regeln (`tools/fbmock.py`, nicht im Repository).

