/** The "·" between two short facts, with its own spacing. */
export function Dot() {
  return (
    <span aria-hidden className="px-0.5">
      ·
    </span>
  );
}

/** Short facts on one line, separated by dots. */
export function Dotted({ items }: { items: readonly React.ReactNode[] }) {
  return (
    <>
      {items.map((item, i) => (
        <span key={i}>
          {i > 0 ? <Dot /> : null}
          {item}
        </span>
      ))}
    </>
  );
}
