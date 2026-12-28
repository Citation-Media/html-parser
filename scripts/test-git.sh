#!/usr/bin/env bash
# Resolve a tag in a disposable local repository, including its workspace
# siblings. The current checkout, its tags and the remote stay untouched.
set -euo pipefail

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
source_dir="$tmp/html-parser"
consumer="$tmp/app"
version=$(node -p "require('./package.json').version")
toolchain=$(sed -n 's/^ *toolchain: "\(.*\)"/\1/p' workspace.blood)
for name in htmlparser htmltokens htmlwalk; do
  grep -Fqx "    version: \"$version\"" "pkg/$name/package.blood"
done

mkdir -p "$source_dir/bench" "$consumer"
cp -R workspace.blood package.lock pkg wasm "$source_dir"
cp -R bench/astbench "$source_dir/bench"
git init -q "$source_dir"
git -C "$source_dir" add .
if [[ -n "${GITHUB_ACTOR:-}" ]]; then
  export GIT_AUTHOR_NAME="$GITHUB_ACTOR" GIT_COMMITTER_NAME="$GITHUB_ACTOR"
  export GIT_AUTHOR_EMAIL="$GITHUB_ACTOR@users.noreply.github.com"
  export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
fi
git -C "$source_dir" commit -q --no-gpg-sign -m "Local Blood package fixture"
git -C "$source_dir" tag --no-sign "v$version"

# Compile the documented native AST example as part of the release.
awk '/^```blood$/ { example=1; next } /^```$/ { example=0 } example' docs/BLOOD.md > "$consumer/test.blood"
grep -q '^test "' "$consumer/test.blood"
cd "$consumer"
echo "Workspace { members: [\"app\"], toolchain: \"$toolchain\" }" > ../workspace.blood
echo 'Package { name: "app", src: ".", deps: [] }' > package.blood
cat >> test.blood <<'BLOOD'

test "consume a read-only tree" {
    let source = "<main><p>Reply</p></main>"
    let tree = htmlparser.parse_tree(source) ?? fail std.NotFound {}
    assert(tree.text(2) == "Reply")
}
BLOOD
export BLOOD_PKG_ALLOW_LOCAL=1
add_package() {
  blood pkg add "file://$source_dir" --name "$1" --tag "v$version" --path "pkg/$1"
}
add_package htmlparser
blood test --frozen
add_package htmlwalk
add_package htmltokens
cat >> test.blood <<'BLOOD'

test "the small packages work alongside the parser" {
    let cursor = htmltokens.Cursor {}
    let tag = cursor.next("<p>Text") ?? fail std.NotFound {}
    assert(tag.kind == htmltokens.OPEN)
    let walker = htmlwalk.Walker {}
    walker.push("<p>Text",true)
    let first = walker.next() ?? fail std.NotFound {}
    assert(first.tag == "p")
}

test "range walkers report implicit SVG closes before the next paragraph" {
    let walker = htmlwalk.ranges("<svg><g><p>Keep.</p>")
    let tags = ""
    while walker.next() is .Some(e) {
        if e.implicit && e.kind == "close" {
            assert(e.start_byte == 8 && e.end_byte == 8)
            tags.push(e.tag)
        }
        if e.tag == "p" { assert(e.depth == 0) }
    }
    assert(!walker.failed && tags == "gsvg")
}
BLOOD
blood test --frozen
