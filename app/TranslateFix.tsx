"use client";

// Lets browser translation (Chrome / Edge) coexist with React.
//
// Translation replaces text nodes with <font> wrappers behind React's back.
// When React later tries to remove or insert next to a node it still thinks is
// in the page, the DOM throws "removeChild: The node to be removed is not a
// child of this node" and the screen goes blank. We make those two calls
// tolerant of that one situation. Everything else behaves as normal.
// See https://github.com/facebook/react/issues/11538

if (typeof window !== "undefined" && !(window as { __translateFix?: boolean }).__translateFix) {
  (window as { __translateFix?: boolean }).__translateFix = true;

  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) {
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(this: Node, newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return newNode;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

export default function TranslateFix() {
  return null;
}
