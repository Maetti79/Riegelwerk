# Riegelwerk 0.2 · Integrationen und Hintergrundjobs

[English](extensions.md) · **Deutsch** · [Alle Handbücher](README.de.md)

## Externe Dienste

Die Anwendung benennt ihre Dienste in der Serverkonfiguration `RGL_SERVICES`. Lokal ist das eine Umgebungsvariable mit JSON-Inhalt. Im Worker kann dieselbe Konfiguration als Secret hinterlegt werden. Zugangsdaten gehören ausschließlich in die Serverkonfiguration.

```sh
export RGL_SERVICES='{"github":{"base":"https://api.github.com/repos/Maetti79/","methods":["GET"],"headers":{"User-Agent":"Riegelwerk-example","Accept":"application/vnd.github+json"}}}'
```

Speichere das Beispiel als `repo.rgl` und starte `node scripts/rgl.mjs run repo.rgl Repository.stars '[]'`.

```text
class Repository
  method stars()
    let repo = api.get("github", "Riegelwerk")
    return repo.stargazers_count
  end
end
```

| Befehl | Ergebnis |
| --- | --- |
| `api.get(service, path)` | GET mit als JSON gelesener Antwort |
| `api.post(service, path, value)` | Sendet JSON per POST und liest die JSON-Antwort |
| `api.request(service, path, method, value)` | Liefert `status`, `ok`, `type` und `text`. Standardmethode ist GET. Der optionale Wert wird als JSON gesendet. |
| `api.download(service, path, destination)` | Speichert die Antwort einschließlich Inhaltstyp und gibt den logischen Dateipfad zurück |
| `json.parse(text)`, `json.stringify(value, pretty)` | Wandelt zwischen JSON-Text und Daten um. `pretty` ist optional. |
| `soap.call(service, path, namespace, operation, fields, action, version)` | Sendet ein SOAP-Envelope und liefert das geprüfte Antwort-XML. Ein SOAP Fault löst einen Fehler aus. |
| `shell.curl(service, path)` | Liest den Antworttext per GET |
| `shell.wget(service, path, destination)` | Speichert den Antwortinhalt als Datei |
| `shell.run(profile, input)` | Startet ein konfiguriertes Programm unter Node, schreibt Text nach stdin und liefert stdout |
| `image.resize(source, dest, maxWidth, maxHeight)` | Schreibt ein proportional verkleinertes PNG und liefert `path`, `width` und `height` |
| `zip.create(destination, paths)` | Packt Dateien und Ordner und liefert `path`, `entries` und `bytes` |
| `job.enqueue(name, payload, delaySeconds, key)` | Persistiert den Auftrag und liefert seine ID. Verzögerung und Schlüssel sind optional. |
| `job.status(id)` | Liefert Zustand, Versuchszahl und Ergebnis oder Fehler. Unbekannte IDs ergeben `null`. |

Pfade beziehen sich auf die konfigurierte Basis-URL. Standardmäßig ist GET freigegeben. Weitere Methoden müssen beim Dienst eingetragen sein. Für den lokalen Testserver wird HTTP auf Loopback unterstützt. Alle übrigen Dienste verwenden HTTPS. Anfragen folgen keinen Weiterleitungen und sind auf 15 Sekunden, 2 MiB Anfrageinhalt und 8 MiB Antwortinhalt begrenzt.

### SOAP

Registriere den SOAP-Dienst mit POST. `fields` verwendet Objekte für verschachtelte Elemente und Listen für wiederholte Elemente. Standard ist SOAP 1.1. Für SOAP 1.2 gib `"1.2"` als letztes Argument an. Der Aufrufer kennt Operation, Namespace und Action aus dem Vertrag des Anbieters.

```text
class Delivery
  method track(request)
    return soap.call("carrier", "tracking", "urn:delivery", "Track", request, "urn:delivery/Track", "1.2")
  end
end
```

### AJAX im Browser

Das Browser-Modul sendet JSON an Pfade der eigenen Anwendung. Für externe Anbieter ruft eine serverseitige RGL-Aktion den registrierten Dienst auf. Ein optionales `AbortSignal` bricht das Warten im Browser ab.

```js
import { ajaxClient } from "/framework/ajax.js";

const ajax = ajaxClient();
const revision = await ajax.get("/api/revision");
const response = await ajax.post("/api/action", { name: "state" });
```

### Shell unter Node

Für die nativen Befehle müssen `curl` und GNU `wget` im Suchpfad verfügbar sein. Für Dienste mit konfigurierten Headern verwende `api.request` oder `api.download`. Der Worker führt `shell.curl` und `shell.wget` über Fetch aus. In der lokalen Worker-Entwicklungsumgebung führt der Node-Adapter die Programme aus. Der [native C++-Server](native.de.md) verwendet eigene, im Manifest definierte Shellprofile.

```sh
export RGL_SHELL_PROFILES='{"wordCount":{"program":"/usr/bin/wc","args":["-w"]}}'
```

`shell.run("wordCount", "eins zwei drei")` startet das festgelegte Programm mit seinen festgelegten Argumenten. Variabler Text gelangt über stdin zum Programm. Ein Aufruf hat 15 Sekunden Laufzeit, 64 KiB Eingabe und 1 MiB Prozessausgabe. Der Pfad im Profil muss zum installierten Programm passen.

## Bilder und Archive

```text
class Assets
  method package()
    image.resize("originals/lampe.webp", "preview/lampe.png", 640, 480)
    return zip.create("downloads/kollektion.zip", ["preview/", "katalog.json"])
  end
end
```

Bilder werden anhand ihres Inhalts als JPEG, PNG oder statisches WebP erkannt. Das Ziel ist ein PNG, das in die angegebene Box passt. Kleine Bilder behalten ihre Größe. Die Grenzen sind 4 Megapixel und 8 MiB Eingabedaten pro Bild.

Ein Ordnerpfad endet mit `/`. ZIP übernimmt seine Unterordner, Dateinamen und Binärdaten. Das Archiv enthält die angegebenen relativen Pfade. Überschneidungen werden einmal aufgenommen und die Zieldatei wird beim erneuten Packen ausgelassen. Ein Archiv darf bis zu 256 Einträge mit insgesamt 8 MiB Quelldaten enthalten. `file.list("preview/")` liefert die gespeicherten Dateien unterhalb dieses Ordners.

## Hintergrundjobs

Ein Handler ist eine RGL-Methode mit `payload` und `context`. Der Kontext enthält die stabile Job-ID und die laufende Versuchszahl. Lege die Klasse in `shop/jobs.rgl` an und trage sie in `shop/jobs.json` ein. Der Katalogexport im Shop verwendet diese Registrierung:

```json
{"catalog.export":{"class":"CatalogExport","method":"run"}}
```

Eine RGL-Aktion kann den Export mit `job.enqueue("catalog.export", null, 0, request.key)` starten. Ein wiederverwendeter Schlüssel liefert für denselben Jobnamen dieselbe ID. Verwende für einen neuen Export einen neuen Schlüssel.

```sh
node scripts/rgl.mjs jobs enqueue catalog.export null 0 example-001
node scripts/rgl.mjs jobs run
node scripts/rgl.mjs jobs status JOB_ID
```

SQLite bzw. D1 speichert `queued`, `running`, `done` und `failed`. Es gibt bis zu drei Versuche mit wachsendem Abstand. Nach einem Prozessabbruch kann ein anderer Runner den Job nach Ablauf seiner Lease übernehmen. Ein später Abschluss eines überholten Versuchs überschreibt das neue Ergebnis nicht. Externe Seiteneffekte können erneut ausgeführt werden. Verwende dafür die stabile Job-ID als Idempotenzschlüssel beim Anbieter.

Der laufende Node-Server prüft die Queue alle zwei Sekunden. Im Worker stößt jede Shopaktion, die Jobs einreiht oder einen offenen Job abfragt, die Verarbeitung an. Für verzögerte Jobs und Wiederholungen ohne Webzugriff muss das Hosting den exportierten `scheduled`-Handler regelmäßig aufrufen, etwa mit einem minütlichen Cron Trigger. Ein Durchlauf bearbeitet bis zu vier fällige Jobs. In der privaten Shop-Demo funktioniert der sofortige Katalogexport über die Verwaltungsseite.

Im Shop können Administratoren unter **Verwaltung → Katalog als ZIP exportieren** ein Archiv mit `products.json` herunterladen. Die Downloadroute prüft die Administratorrolle und den Abschluss des Jobs.
