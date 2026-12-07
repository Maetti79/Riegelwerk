# Die WA-Sprache

[English](language.md) · **Deutsch** · [Alle Handbücher](README.de.md)

`wa` ist der native C++20-Interpreter und HTTP-Server für vertrauenswürdigen Anwendungscode. Der Server liest die im Manifest benannten Dateien beim Start, kompiliert sie zu einem Syntaxbaum und erstellt pro Aufruf eine Ausführung mit eigenen lokalen Variablen und Objekten. Der Name WebAssembler bezieht sich auf diese Projektsprache. Das Dateiformat ist UTF-8-Quelltext. Für WebAssembly-Binärmodule gibt es keinen Compiler.

## Syntax

Eine Anweisung steht auf einer Zeile. Leerzeilen sind zulässig. Beide Lexer erkennen Kommentare ab `#` außerhalb von Strings. Bezeichner bestehen aus ASCII-Buchstaben, Ziffern und Unterstrichen und beginnen mit einem Buchstaben oder Unterstrich. Strings verwenden doppelte Anführungszeichen und JSON-Escapes.

```ebnf
program   = { class | interface } ;
interface = "interface" name NL { signature NL } "end" NL ;
class     = "class" name [ "implements" name { "," name } ] NL
            { signature NL block "end" NL } "end" NL ;
signature = "method" name "(" [ name { "," name } ] ")" ;
block     = { statement NL } ;
statement = ("let" | "set") ( name | "self." name ) "=" expr
          | "return" [ expr ] | expr
          | "if" expr "then" NL block [ "else" NL block ] "end"
          | "while" expr NL block "end"
          | "for" "each" name "in" expr NL block "end"
          | "switch" expr NL { "case" expr NL block } [ "default" NL block ] "end" ;
```

Werte sind Zahlen, Strings, Booleans, `null`, Listen, Datenobjekte und Instanzen. `new Class(args)` ruft einen vorhandenen Konstruktor `init` auf. `self.name` liest Instanzfelder. Eine Methode sieht ihre Parameter, lokalen Namen und die vom Host registrierten Operationen. Interfaceprüfungen vergleichen Methodennamen und Parameteranzahl. Interfaces werden in derselben Quelldatei wie die implementierende Klasse deklariert.

Ausdrücke erlauben Literale, Namen, Listenliterale, Klammerung, Feldzugriff und Methodenaufrufe. Die Reihenfolge von schwach nach stark ist `or`, `and`, Gleichheit, Vergleiche, Addition/Subtraktion, Multiplikation/Division, unäre Operatoren und Memberzugriff. Binäre Operatoren gleicher Stärke gruppieren links. `and` und `or` werten nur die benötigten Operanden aus. Fehlende Datenfelder ergeben `null`. Native numerische Operationen erwarten Zahlen. Für Preise verwendet das Beispiel ganze Cent.

Der Interpreter begrenzt Schritte, Aufruftiefe und Ausführungszeit. Die Regeln gelten für vertrauenswürdigen Quellcode aus dem Projekt. Clientanfragen können nur im Manifest eingetragene Ziele aufrufen.

## Diagnose und Editor

`build/wa check DATEI.rgl` meldet Syntaxfehler mit Dateiname, Zeile und Spalte. `build/wa lsp` spricht das Language Server Protocol über stdin/stdout und liefert beim Öffnen und Ändern eines Dokuments Diagnosen. LSP-Clients verwenden UTF-16-Positionen. Für den Start wird das gebaute Binary mit dem Argument `lsp` als Sprachserver für `*.rgl` eingetragen. Die VS-Code-Syntaxdefinition liegt in `editors/vscode/`. Unter Linux oder macOS aktiviert `ln -s "$PWD/editors/vscode" ~/.vscode/extensions/maetti79.webassembler-language-0.3.0` die Hervorhebung nach dem Neuladen des Editors. Diese Erweiterung liefert ausschließlich die Grammatik.

## Gemeinsame Sprachtests

`make conformance` führt dieselben 22 WA-Dateien gegen beide Interpreter aus. Die Fixtures prüfen Werte, Fehlerphase und bei Syntaxfehlern Zeile und Spalte. Der native Server ist die Hauptlaufzeit.
