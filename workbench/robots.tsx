import { createRoot } from "react-dom/client";
import type { Mood } from "../src/model";
import { modelName } from "../src/robot/looks";
import { RobotPicture } from "../src/robot/RobotPicture";
import "../src/styles.css";

const SKUS = "R675020 R694020 R890020 R980040 e515020 i355020 i755840 j755840 s955840 m611220 unknown".split(" ");
const MOODS: Mood[] = ["calm", "busy", "warning", "off"];

createRoot(document.getElementById("robots")!).render(
  SKUS.map((sku, index) => (
    <figure key={sku}>
      <RobotPicture sku={sku} mood={MOODS[index % 4]} size={240} turnable />
      <figcaption>
        <RobotPicture sku={sku} mood="calm" size={28} /> {modelName(sku)}
      </figcaption>
    </figure>
  )),
);
