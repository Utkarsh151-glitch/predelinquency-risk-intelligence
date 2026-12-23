import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Draws a chart for the width it really has, instead of shrinking it. */
export function Responsive({ children, minHeight }: { children: (width: number) => ReactNode; minHeight?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} style={{ minHeight }}>
      {width > 0 && children(width)}
    </div>
  );
}
