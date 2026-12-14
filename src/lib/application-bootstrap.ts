export interface ApplicationBootstrapDependencies<Container, Root, Element> {
  getContainer: () => Container | null;
  createRoot: (container: Container) => Root;
  createElement: () => Element;
  mount: (root: Root, element: Element) => void;
}

export function bootstrapApplication<Container, Root, Element>(
  dependencies: ApplicationBootstrapDependencies<Container, Root, Element>,
): Root {
  const container = dependencies.getContainer();
  if (container == null) {
    throw new Error("Application root element '#root' was not found.");
  }

  const root = dependencies.createRoot(container);
  const element = dependencies.createElement();
  dependencies.mount(root, element);
  return root;
}
