import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntervalChart } from "../charts/IntervalChart";
import { ChartFrame } from "./ChartFrame";
import { DataTable } from "./DataTable";
import { SliderField } from "./SliderField";

afterEach(cleanup);

describe("ChartFrame", () => {
  it("shows the table only when asked", () => {
    render(
      <ChartFrame title="A finding" subtitle="Unit" source="Test." table={<p>the numbers</p>}>
        <p>chart</p>
      </ChartFrame>,
    );
    expect(screen.queryByText("the numbers")).toBeNull();
    const button = screen.getByRole("button", { name: "Show data" });
    fireEvent.click(button);
    expect(screen.getByText("the numbers")).toBeTruthy();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("figure", { name: "A finding" })).toBeTruthy();
  });
});

describe("DataTable", () => {
  it("names its rows and columns", () => {
    render(
      <DataTable
        caption="Scores"
        rows={[{ name: "GRU", value: 0.5 }]}
        columns={[{ header: "Model", cell: (r) => r.name }, { header: "Value", numeric: true, cell: (r) => r.value }]}
      />,
    );
    expect(screen.getByRole("rowheader").textContent).toBe("GRU");
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Model", "Value"]);
  });
});

describe("SliderField", () => {
  const setup = () => {
    const onChange = vi.fn();
    render(<SliderField label="Cut-off" value={0.5} min={0.01} max={0.99} step={0.01} digits={2} onChange={onChange} />);
    return { onChange, box: screen.getByLabelText<HTMLInputElement>("Cut-off"), slider: screen.getByRole("slider") };
  };
  it("reports values from the slider and the box", () => {
    const { onChange, box, slider } = setup();
    fireEvent.change(slider, { target: { value: "0.7" } });
    expect(onChange).toHaveBeenLastCalledWith(0.7);
    fireEvent.change(box, { target: { value: "0.25" } });
    expect(onChange).toHaveBeenLastCalledWith(0.25);
  });
  it.each(["", "1.5", "-1"])("ignores %j and returns to the last value", (typed) => {
    const { onChange, box } = setup();
    fireEvent.change(box, { target: { value: typed } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(box.value).toBe("0.50");
  });
});

describe("IntervalChart", () => {
  const rows = [
    { model: "ensemble" as const, estimate: { value: 0.5, interval: [0.4, 0.6] as [number, number] } },
    { model: "gru" as const, estimate: { value: 0.45, interval: [0.4, 0.5] as [number, number] }, note: "worse" },
  ];
  it.each([343, 1040])("puts the dot and both ends at the right place, %d px wide", (width) => {
    const { container } = render(<IntervalChart rows={rows} width={width} axisTitle="Metric" />);
    const [, from, to] = container.querySelector("path[stroke='var(--ensemble)']")!.getAttribute("d")!.match(/^M([\d.]+) [\d.]+H([\d.]+)/)!;
    const dot = Number(container.querySelector("path[fill='var(--ensemble)']")!.getAttribute("d")!.match(/^M([\d.]+)/)![1]);
    expect(dot).toBeCloseTo((Number(from) + Number(to)) / 2, 6);
    expect(Number(to)).toBeLessThanOrEqual(width);
  });
  it("describes every value for screen readers", () => {
    render(<IntervalChart rows={rows} width={800} axisTitle="Metric" />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "Metric. Ensemble 0.500, 95% interval 0.400 to 0.600. GRU 0.450, 95% interval 0.400 to 0.500, worse");
  });
});
