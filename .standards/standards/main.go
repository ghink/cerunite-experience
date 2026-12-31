// Package main checks first-party Go declarations and application error construction
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

// issue describes a source location that fails a project rule
type issue struct {
	Path string `json:"path"`
	Line int    `json:"line"`
	Rule string `json:"rule"`
	Name string `json:"name,omitempty"`
}

// main scans the selected source roots and reports standards failures
func main() {
	asJSON := flag.Bool("json", false, "Render machine-readable findings")
	project := flag.String("project", "", "Select project-specific error rules")
	checkFormat := flag.Bool("format", false, "Check canonical Go formatting")
	flag.Parse()
	roots := flag.Args()
	if len(roots) == 0 {
		roots = []string{"."}
	}

	// Collects findings from each selected source root
	findings := []issue{}
	for _, root := range roots {
		projectName := *project
		if projectName == "" {
			projectName = sourceProject(root)
		}
		results, err := scanRoot(root, projectName, *checkFormat)
		if err != nil {
			fmt.Fprintln(os.Stderr, "source scan failed:", root, err)
			os.Exit(2)
		}
		findings = append(findings, results...)
	}

	if *asJSON {
		if err := json.NewEncoder(os.Stdout).Encode(findings); err != nil {
			os.Exit(2)
		}
	} else {
		for _, finding := range findings {
			fmt.Printf("%s:%d: %s %s\n", finding.Path, finding.Line, finding.Rule, finding.Name)
		}
		fmt.Printf("Go standards: %d findings\n", len(findings))
	}
	if len(findings) > 0 {
		os.Exit(1)
	}
}

// scanRoot inspects maintained Go source and optional formatting within one root
func scanRoot(root, project string, checkFormat bool) ([]issue, error) {
	findings := []issue{}
	applicationErrors := project == "cerunite-core" || project == "cerunite-sdk-go" || project == "integration-lab"
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			switch entry.Name() {
			case "node_modules", "dist", ".local", ".cache", ".git", ".standards":
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".go") && !strings.HasSuffix(path, ".go.inc") {
			return nil
		}

		// Checks declarations before optional canonical formatting
		results, err := inspectFileForProject(path, applicationErrors)
		if err != nil {
			return err
		}
		findings = append(findings, results...)
		if checkFormat && strings.HasSuffix(path, ".go") {
			formatted, err := formattedFile(path)
			if err != nil {
				return err
			}
			if !formatted {
				findings = append(findings, issue{Path: path, Line: 1, Rule: "go-format"})
			}
		}
		return nil
	})
	return findings, err
}

// inspectFile checks one parsed Go source file against declaration and error rules
func inspectFile(path string) ([]issue, error) {
	return inspectFileForProject(path, false)
}

// formattedFile checks whether source uses canonical Go formatting
func formattedFile(path string) (bool, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return false, err
	}
	formatted, err := format.Source(raw)
	return bytes.Equal(raw, formatted), err
}

// inspectFileForProject checks declarations and project-specific error construction
func inspectFileForProject(path string, applicationErrors bool) ([]issue, error) {
	positions := token.NewFileSet()
	var source any
	offset := 0
	if strings.HasSuffix(path, ".go.inc") {
		raw, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		source = "package overlay\n" + string(raw)
		offset = 1
	}
	file, err := parser.ParseFile(positions, path, source, parser.ParseComments)
	if err != nil {
		return nil, err
	}

	findings := []issue{}
	add := func(node ast.Node, rule, name string) {
		findings = append(findings, issue{Path: filepath.ToSlash(path), Line: positions.Position(node.Pos()).Line - offset, Rule: rule, Name: name})
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	lines := strings.Split(string(raw), "\n")

	// Check named declarations and anonymous function bodies
	for _, declaration := range file.Decls {
		switch value := declaration.(type) {
		case *ast.FuncDecl:
			if !functionalComment(value.Doc) {
				add(value, "function-comment", value.Name.Name)
			}
			inspectFunction(value, value.Body, value.Name.Name, path, lines, positions, offset, add)
		case *ast.GenDecl:
			inspectExports(value, add)
		}
	}
	ast.Inspect(file, func(node ast.Node) bool {
		if value, ok := node.(*ast.FuncLit); ok {
			inspectFunction(value, value.Body, "callback", path, lines, positions, offset, add)
		}
		return true
	})

	inspectComments(file, add)
	findings = append(findings, inspectLineLengths(path, lines)...)
	if applicationErrors && !strings.HasSuffix(path, "_test.go") && !errorBoundary(path, file.Name.Name) {
		inspectErrors(file, add)
	}
	return findings, nil
}

// inspectComments checks complete comment groups for functional wording
func inspectComments(file *ast.File, add func(ast.Node, string, string)) {
	for _, group := range file.Comments {
		for _, rule := range commentRules(group.Text()) {
			add(group, rule, "")
		}
	}
}

// inspectLineLengths reports source lines exceeding the readable width limit
func inspectLineLengths(path string, lines []string) []issue {
	findings := []issue{}
	for index, line := range lines {
		if len([]rune(line)) > 160 {
			findings = append(findings, issue{Path: filepath.ToSlash(path), Line: index + 1, Rule: "line-length"})
		}
	}
	return findings
}

// errorBoundary restricts textual error declarations to the designated module packages
func errorBoundary(path, name string) bool {
	directory := filepath.Dir(path)
	if name == "apperrors" && filepath.Base(directory) == name && filepath.Base(filepath.Dir(directory)) == "internal" {
		return sourceProject(filepath.Dir(filepath.Dir(directory))) == "cerunite-core"
	}
	return name == "sdkerrors" && filepath.Base(directory) == name && sourceProject(filepath.Dir(directory)) == "cerunite-sdk-go"
}

// inspectExports requires individual comments for exported declarations and public type members
func inspectExports(declaration *ast.GenDecl, add func(ast.Node, string, string)) {
	for _, specification := range declaration.Specs {
		doc := declaration.Doc
		if declaration.Lparen.IsValid() {
			doc = nil
		}
		switch value := specification.(type) {
		case *ast.TypeSpec:
			if value.Doc != nil {
				doc = value.Doc
			}
			if value.Name.IsExported() && !functionalComment(doc) {
				add(value, "export-comment", value.Name.Name)
			}
			inspectTypeMembers(value, add)

		case *ast.ValueSpec:
			if value.Doc != nil {
				doc = value.Doc
			}
			for _, name := range value.Names {
				if name.IsExported() && !functionalComment(doc) {
					add(value, "export-comment", name.Name)
				}
			}
		}
	}
}

// inspectTypeMembers checks named interface methods and exported fields on public types
func inspectTypeMembers(value *ast.TypeSpec, add func(ast.Node, string, string)) {
	var fields *ast.FieldList
	switch shape := value.Type.(type) {
	case *ast.InterfaceType:
		fields = shape.Methods
	case *ast.StructType:
		if value.Name.IsExported() {
			fields = shape.Fields
		}
	}
	if fields == nil {
		return
	}
	for _, field := range fields.List {
		for _, name := range field.Names {
			if name.IsExported() && !functionalComment(field.Doc) && !functionalComment(field.Comment) {
				add(field, "member-comment", name.Name)
			}
		}
	}
}

// functionalComment distinguishes a description from empty text or tool directives
func functionalComment(group *ast.CommentGroup) bool {
	if group == nil {
		return false
	}
	text := strings.TrimSpace(group.Text())
	if strings.HasPrefix(text, "TODO") || strings.HasPrefix(text, "FIXME") || strings.HasPrefix(text, "nolint") {
		return false
	}
	return len(strings.Fields(text)) >= 2 && !strings.HasPrefix(text, "@")
}

// commentRules checks first-party prose independently of line and block comment delimiters
func commentRules(text string) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	rules := []string{}
	patterns := map[string]string{
		"comment-full-stop":   `[.。](?:\s|$)`,
		"comment-rationale":   `(?i)\b(?:because|so that|otherwise|this avoids|this also|trade-off)\b`,
		"comment-attribution": `(?i)(?:@author\b|\bauthor:|co-authored-by|generated (?:by|with)|[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})`,
	}
	for rule, pattern := range patterns {
		if regexp.MustCompile(pattern).MatchString(text) {
			rules = append(rules, rule)
		}
	}

	if strings.ContainsFunc(text, func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
		rules = append(rules, "comment-language")
	}
	for _, line := range strings.Split(text, "\n") {
		if regexp.MustCompile(`\b(?:TODO|FIXME)\b`).MatchString(line) && !regexp.MustCompile(`^\s*(?:TODO|FIXME)\(issue-[1-9][0-9]*\): \S`).MatchString(line) {
			rules = append(rules, "comment-issue")
			break
		}
	}
	if strings.Count(text, "\n") > 1 || len([]rune(text)) > 200 {
		rules = append(rules, "comment-description-size")
	}
	sort.Strings(rules)
	return rules
}

// inspectFunction checks bounded function spans and visible responsibility paragraphs
func inspectFunction(
	node ast.Node, body *ast.BlockStmt, name, path string, lines []string,
	positions *token.FileSet, offset int, add func(ast.Node, string, string),
) {
	if body == nil {
		return
	}
	start := positions.Position(body.Pos()).Line - offset
	end := positions.Position(body.End()).Line - offset
	limit := 60
	if strings.HasSuffix(path, "_test.go") {
		limit = 120
	}
	if end-start+1 > limit {
		add(node, "function-length", name)
	}
	if start >= end {
		return
	}

	// Measure uninterrupted paragraphs and functional section descriptions
	longest, run, comments := 0, 0, 0
	for _, line := range lines[start : end-1] {
		if strings.TrimSpace(line) == "" {
			run = 0
		} else {
			run++
			longest = max(longest, run)
		}
		if strings.HasPrefix(strings.TrimSpace(line), "//") || strings.HasPrefix(strings.TrimSpace(line), "/*") {
			comments++
		}
	}

	if longest > 20 {
		add(node, "function-paragraph", name)
	}
	if end-start >= 40 && comments == 0 {
		add(node, "function-section-comment", name)
	}
}

// sourceProject resolves application error rules from a root path or its module identity
func sourceProject(root string) string {
	absolute, err := filepath.Abs(root)
	if err != nil {
		return ""
	}
	for directory := absolute; ; directory = filepath.Dir(directory) {
		if raw, err := os.ReadFile(filepath.Join(directory, "go.mod")); err == nil {
			if project := moduleProject(raw); project != "" {
				return project
			}
		}
		if filepath.Dir(directory) == directory {
			return filepath.Base(absolute)
		}
	}
}

// moduleProject identifies maintained applications from their Go module declaration
func moduleProject(raw []byte) string {
	for _, line := range strings.Split(string(raw), "\n") {
		if !strings.HasPrefix(line, "module ") {
			continue
		}
		module := strings.TrimSpace(strings.TrimPrefix(line, "module "))
		if module == "Cerunite" {
			return "cerunite-core"
		}
		if strings.Contains(module, "cerunite-sdk-go") {
			return "cerunite-sdk-go"
		}
		if strings.Contains(module, "cerunite/") {
			return "integration-lab"
		}
	}
	return ""
}

// importedNames resolves canonical import paths including aliases and dot imports
func importedNames(file *ast.File) map[string]string {
	names := map[string]string{}
	for _, imported := range file.Imports {
		path, err := strconv.Unquote(imported.Path.Value)
		if err != nil {
			continue
		}
		name := filepath.Base(path)
		if strings.Contains(path, "/gofiber/fiber/") {
			name = "fiber"
		}
		if imported.Name != nil {
			name = imported.Name.Name
		}
		if name == "." {
			name += path
		}
		names[name] = path
	}
	return names
}

// calledFunction resolves imported selectors and directly assigned function aliases
func calledFunction(expression ast.Expr, imports map[string]string, depth int) string {
	if depth > 8 {
		return ""
	}
	switch value := expression.(type) {
	case *ast.SelectorExpr:
		if owner, ok := value.X.(*ast.Ident); ok && owner.Obj == nil {
			return imports[owner.Name] + "." + value.Sel.Name
		}
	case *ast.Ident:
		if value.Obj == nil {
			for name, path := range imports {
				key := path + "." + value.Name
				if strings.HasPrefix(name, ".") && knownImportedFunction(key) {
					return key
				}
			}
			return value.Name
		}

		switch declaration := value.Obj.Decl.(type) {
		case *ast.AssignStmt:
			for index, target := range declaration.Lhs {
				if name, ok := target.(*ast.Ident); ok && name.Obj == value.Obj && index < len(declaration.Rhs) {
					return calledFunction(declaration.Rhs[index], imports, depth+1)
				}
			}
		case *ast.ValueSpec:
			for index, name := range declaration.Names {
				if name.Obj == value.Obj && index < len(declaration.Values) {
					return calledFunction(declaration.Values[index], imports, depth+1)
				}
			}
		}
	}
	return ""
}

// knownImportedFunction identifies the standard functions inspected through dot imports
func knownImportedFunction(name string) bool {
	switch name {
	case "errors.New", "errors.Join", "fmt.Errorf", "fmt.Sprintf", "fmt.Sprint", "net/http.Error", "os.Exit", "log.Fatal", "log.Fatalf", "log.Fatalln":
		return true
	}
	return false
}

// inspectErrors rejects textual application errors and uncontrolled process termination
func inspectErrors(file *ast.File, add func(ast.Node, string, string)) {
	imports := importedNames(file)
	ast.Inspect(file, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok {
			return true
		}
		key := calledFunction(call.Fun, imports, 0)
		if key == "errors.New" || key == "fmt.Errorf" || strings.HasSuffix(key, "/fiber/v3.NewError") ||
			key == "net/http.Error" && len(call.Args) > 1 && literalMessage(call.Args[1], imports) {
			add(call, "local-application-error", key)
		}
		if file.Name.Name != "main" && (key == "os.Exit" || strings.HasPrefix(key, "log.Fatal")) {
			add(call, "application-exit", key)
		}
		return true
	})

	for _, declaration := range file.Decls {
		function, ok := declaration.(*ast.FuncDecl)
		if !ok || function.Body == nil {
			continue
		}
		inspectErrorFunction(function, imports, add)
	}
}

// literalMessage identifies ad hoc text passed directly to an HTTP error response
func literalMessage(expression ast.Expr, imports map[string]string) bool {
	switch value := expression.(type) {
	case *ast.BasicLit, *ast.BinaryExpr:
		return true
	case *ast.CallExpr:
		name := calledFunction(value.Fun, imports, 0)
		return name == "fmt.Sprintf" || name == "fmt.Sprint"
	}
	return false
}

// inspectErrorFunction checks textual error implementations and business panic paths
func inspectErrorFunction(function *ast.FuncDecl, imports map[string]string, add func(ast.Node, string, string)) {
	ast.Inspect(function.Body, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if ok && calledFunction(call.Fun, imports, 0) == "panic" && function.Name.Name != "init" && !strings.HasPrefix(function.Name.Name, "must") {
			add(call, "application-panic", function.Name.Name)
		}
		returned, ok := node.(*ast.ReturnStmt)
		if !ok {
			return true
		}
		for _, result := range returned.Results {
			if call, ok := result.(*ast.CallExpr); ok && calledFunction(call.Fun, imports, 0) == "errors.Join" {
				add(returned, "unclassified-error-join", function.Name.Name)
			}
			if function.Recv != nil && function.Name.Name == "Error" && isTextualError(result) {
				add(returned, "local-error-type", function.Name.Name)
			}
		}
		return true
	})
}

// isTextualError identifies newly constructed messages while allowing delegated wrapper messages
func isTextualError(expression ast.Expr) bool {
	if call, ok := expression.(*ast.CallExpr); ok {
		if selector, ok := call.Fun.(*ast.SelectorExpr); ok && selector.Sel.Name == "Error" && len(call.Args) == 0 {
			return false
		}
	}
	return true
}
