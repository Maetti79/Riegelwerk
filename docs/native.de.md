# Nativer Riegelwerk-Server

[English](native.md) · **Deutsch** · [Alle Handbücher](README.de.md)

Ein Linux-Prozess bedient HTTP und WebSocket, interpretiert die RGL-Anwendung und führt fällige Hintergrundjobs aus. C++20, Boost.Beast, SQLite, libcurl, libxml2 und libarchive bilden die Laufzeit. JavaScript im Browser aktualisiert die Beispielseite nach Preisänderungen. Zum Bauen und Starten des Servers genügen der C++-Compiler und die unten aufgeführten Systempakete.

## Bauen und ausführen

[Installation, nativer Riegelwerk-Shop, TLS und Dienstbetrieb](operations.de.md) · [Benannte Aktionen, API und MCP](actions.de.md)

Für das kleinere Katalogbeispiel starte `./build/rgl serve examples/catalog/app.json --port 8080`. Es dient als eigenständiges RGL-Beispiel. Der HTTP/1.1-Server reserviert fünf aktive Verbindungen je direkter Client-IP. Der Listener verwaltet bis zu 128 Sockets einschließlich wartender Verbindungen. 32 Arbeitsthreads übernehmen Handshakes, aktive Anfragen und WebSockets. Wartezeiten zwischen HTTP-Anfragen belegen keinen Arbeitsthread. Ein WebSocket unter `/live` oder `/socket` belegt dabei einen Platz. Gleichzeitige Asset-Downloads und Medienabrufe teilen sich die übrigen Plätze. Live-Updates erreichen verbundene Clients desselben Prozesses.

Die Preisregel aus dem bisherigen Shop ist unverändert ausführbar:

```sh
./build/rgl check shop/shop.rgl
./build/rgl run shop/shop.rgl CartPrice.total '[[{"price":3400,"qty":2}]]'
curl -s http://127.0.0.1:8080/api/action -H 'Content-Type: application/json' --data '{"name":"quote","input":{"id":"ripple","qty":2}}'
```

Die CLI liefert `6800`, die HTTP-Antwort `{"result":6800}`. Preise werden aus dem Katalog gelesen. Eine Aktion darf für den Browser nur einen registrierten Namen und Eingabedaten entgegennehmen.

## Eine Anwendung schreiben

Das Manifest registriert Quelldateien, Routen, Aktionen, Jobhandler, zugängliche Datensammlungen und einzelne öffentliche Asset-Dateien unter `publicFiles`. Eine Route zeigt auf eine RGL-Methode mit einem Requestparameter. Dieser enthält `method`, `path`, `query` und den als JSON gelesenen `body`. Ein abschließender Routenparameter wie `/exports/:id` steht unter `request.params.id`. Eine Aktion erhält `input`. Eine Jobmethode erhält `payload` und `context`. Verzeichnis- und Quellpfade im Manifest beziehen sich auf dessen Verzeichnis. Kopierbare Beispiele stehen in [app.json](../examples/catalog/app.json) und [catalog.rgl](../examples/catalog/catalog.rgl).

```text
class Hello
  method page(request)
    http.setHeader("Content-Language", "de")
    return http.html("<h1>Hallo aus RGL</h1>")
  end
end
```

Für diese Datei genügt ein Manifest mit `{"sources":["hello.rgl"],"routes":{"GET /":"Hello.page"}}`.

| Bereich | Native Operationen |
| --- | --- |
| HTTP und Live | `http.html`, `http.setHeader`, `http.setStatus`, `http.fail`, `live.emit` |
| Darstellung und Daten | `view.read`, `html.escape`, `text.replace`, `money.euro`, `num.inRange`, `list.append`, `data.get`, `data.set`, `data.pair` |
| SQLite | `db.read`, `db.list`, `db.save`, `db.remove` für registrierte Collections |
| Dateiübertragung | `upload.save()` verarbeitet einen rohen Bild-Body oder das Multipart-Feld `file`. `http.file(path, type)` sendet eine Datei nach der Rollenprüfung in RGL. |
| Dateien und Medien | `file.read` und `file.write` für Text, `file.list`, `file.size`, `file.remove`, `image.resize` für PNG/JPEG/WebP nach PNG und `zip.create` |
| Integration | `api.get`, `api.post`, `api.request`, `api.download`, `json.parse`, `json.stringify`, `soap.call` für SOAP 1.1/1.2 |
| Prozesse | `shell.run` für ein festes Profil, `shell.curl`, `shell.wget` für registrierte Dienste |
| Hintergrundjobs | `job.enqueue(name, payload, delaySeconds, key)`, `job.status(id)` |
| Berechtigung | `auth.admin()` prüft die für diesen Request bestätigte Administratorrolle |

Im nativen Manifest stehen HTTP-Dienste unter `services` und feste Programme unter `shellProfiles`. Die Konfigurationsobjekte entsprechen `RGL_SERVICES` und `RGL_SHELL_PROFILES` in der [Befehlsreferenz](extensions.de.md). Zugangsdaten gehören ausschließlich in eine private Serverkonfiguration. Weder das Manifest noch `.rgl`-Dateien werden als öffentliche Assets ausgeliefert, sofern das öffentliche Verzeichnis wie im Beispiel getrennt gewählt wird. Die SQLite-Queue hat drei Versuche, einen optionalen Deduplizierungsschlüssel und nimmt nach einem Neustart offene Jobs wieder auf. Lange oder wiederholte externe Seiteneffekte benötigen einen Idempotenzschlüssel beim Anbieter.

## Administration und Live-Verhalten

Verwaltungsaktionen im kleinen Katalogbeispiel benötigen ein vom Betreiber gesetztes `RGL_ADMIN_TOKEN` mit mindestens 32 Zeichen und den passenden Bearer-Token des Clients. Das Beispiel prüft die Rolle vor Preisänderungen, Exporten und Jobstatus. Ein Preisupdate speichert die Änderung und sendet an alle verbundenen Tabs eine Aktualisierung. Eine neue Verbindung lädt den aktuellen Katalog erneut. Der Broadcast umfasst die Verbindungen desselben Prozesses. Die Datenbank bewahrt den Zustand bei Neustarts.

Die Verwaltungsrechte des vollständigen Shops sind einem Kundenkonto zugeordnet. Details zu Registrierung, Adminvergabe, Konfiguration und Datenmigration stehen im [Betriebshandbuch](operations.de.md).
