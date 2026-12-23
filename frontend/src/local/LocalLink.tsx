import { NavLink } from "react-router";
import { runningSchema, useLocal } from "./api";

/** Appears in the menu only while the Python API is running on this computer. */
export default function LocalLink({ onClick }: { onClick: () => void }) {
  const { data } = useLocal("/", runningSchema);
  return data && <li><NavLink to="/local/customers" onClick={onClick}>Local</NavLink></li>;
}
