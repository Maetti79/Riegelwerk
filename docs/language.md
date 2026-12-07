# The WA language

**English** · [Deutsch](language.de.md) · [All guides](README.md)

<a name="die-wa-sprache"></a>

`wa` is the native C++20 interpreter and HTTP server for trusted application code. At startup it reads the source files named in the manifest and compiles them into a syntax tree. Each invocation gets its own local variables and objects. WebAssembler uses UTF-8 `.rgl` source files. WebAssembly binary modules are a separate format and this project does not compile them.

## Syntax

Write one statement per line. Blank lines are allowed. In both lexers, `#` starts a comment anywhere outside a string. Identifiers use ASCII letters, digits and underscores and must start with a letter or underscore. Strings use double quotes and JSON escape sequences.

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

Values include numbers, strings, booleans, `null`, lists, data objects and class instances. `new Class(args)` invokes `init` if the class defines it. Use `self.name` to read an instance field. A method can access its parameters, local names and host-registered operations. Interface checks match method names and parameter counts. Declare an interface in the same source file as its implementing class.

Expressions support literals, names, list literals, parentheses, field access and method calls. Operator precedence from lowest to highest is `or`, `and`, equality, comparisons, addition and subtraction, multiplication and division, unary operators, then member access. Binary operators at the same precedence associate to the left. `and` and `or` short-circuit. A missing data field evaluates to `null`. Native arithmetic expects numbers. The shop represents prices in integer cents.

The interpreter limits execution steps, call depth and elapsed time. It runs trusted project sources. A client request can invoke only targets registered in the manifest.

<a name="diagnose-und-editor"></a>

## Diagnostics and editor support

`build/wa check FILE.rgl` reports syntax errors with a filename, line and column. `build/wa lsp` speaks the Language Server Protocol over stdin and stdout. It reports diagnostics when a document is opened or changed and uses UTF-16 positions. Configure your LSP client to launch the built executable with the `lsp` argument for `*.rgl` files.

The VS Code syntax extension lives in `editors/vscode/`. On Linux or macOS, run `ln -s "$PWD/editors/vscode" ~/.vscode/extensions/maetti79.webassembler-language-0.3.0` from the repository root and reload the editor to enable highlighting. The extension supplies the grammar. Configure the language server separately for diagnostics.

<a name="gemeinsame-sprachtests"></a>

## Shared language tests

`make conformance` runs the same 22 WA files against both interpreters. The fixtures check values, the phase in which an error occurs and the line and column of syntax errors. The native server is the primary runtime.
