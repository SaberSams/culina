import Sandbox from "./sandbox";
export default function Page() {
  return <Sandbox connected={process.env.CULINA_DEMO_CONNECTED === "1"} />;
}
