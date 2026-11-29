// What a function of a source file writes, read from the parsed source with
// the TypeScript compiler: the calls it makes and the JSX elements it draws,
// in the order of the source. A test that holds the order of two things in a
// component reads it here, and not by where two strings stand in the file's
// text: a comment that names a call is no call, and a call and an element of
// one name are two names.
import ts from "typescript";

// The name of what is called, `callee`, as its dotted names: `acks.drew` for
// `acks.drew(...)`, `view.alarms.map` for `view.alarms.map(...)`. An optional
// step is a plain one (`current.refresh` for `current?.refresh()`), a call
// in the chain is `()` (`session.resolveTag().then`), and what stands in
// brackets, or is asserted, is passed through to what it holds. Anything
// else is named by its text as written.
function nameOf(callee: ts.Expression, source: ts.SourceFile): string {
  if (ts.isIdentifier(callee)) return callee.text;
  if (callee.kind === ts.SyntaxKind.ThisKeyword) return "this";
  if (ts.isPropertyAccessExpression(callee)) return nameOf(callee.expression, source) + "." + callee.name.text;
  if (ts.isCallExpression(callee)) return nameOf(callee.expression, source) + "()";
  if (ts.isParenthesizedExpression(callee) || ts.isNonNullExpression(callee)) return nameOf(callee.expression, source);
  return callee.getText(source);
}

// The body of the function or component `within` of `source`: a function
// declared under that name, or a constant of that name whose value is an
// arrow function or a function expression. Undefined where the source holds
// none.
function functionNamed(source: ts.SourceFile, within: string): ts.Node | undefined {
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === within) found = node;
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === within && node.initializer !== undefined
      && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) found = node.initializer;
    else node.forEachChild(visit);
  };
  visit(source);
  return found;
}

// For the function or component `within` of the TSX text `source`, in the
// order of the source: the name of each call, its whole dotted callee, and
// of each JSX element, its tag in angle brackets (`<HealthView>` for
// `<HealthView ... />` and for `<HealthView>...</HealthView>`), so that a
// call and an element of one name are told apart. A call stands before the
// calls and the elements written inside it, and an element before those
// inside it. What a function written inside `within` calls and draws is
// listed where it is written; a `new` is no call, and a fragment no element.
// It throws where the source holds no function of that name, so that a pin
// on a function that was renamed fails for that reason.
export function drawnInOrder(source: string, within: string): string[] {
  const parsed = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const body = functionNamed(parsed, within);
  if (body === undefined) throw new Error("no function " + within + " in the source");
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) names.push(nameOf(node.expression, parsed));
    else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) names.push("<" + node.tagName.getText(parsed) + ">");
    node.forEachChild(visit);
  };
  visit(body);
  return names;
}
