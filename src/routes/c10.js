// Whispering Pines
export default ({ follow, cross, bearSit, wait, until, go, hop, use, attack, stop, gateOpen, P, B, T }) => {
  const has = (art) => B.L.items.some((i) => i.art === art && (i.carrier || i.done));
  return [
    ["beetle + bone", () => {
      go({ otter: 9, fox: 7 });
      attack("otter", 1);
      go({ otter: 15, fox: 14 });
    }],
    ["crate + two plates", () => {
      go({ otter: 24 });
      go({ otter: 28 }, 8, { noJump: true }); // crate onto the first plate
      hop("otter", 30);
      bearSit("otter", 31);
      until(() => gateOpen("A"), 4, "gate A");
      go({ otter: 36, fox: 35 }, 8);
      follow("fox");
    }],
    ["two-seat lift", () => {
      go({ otter: 41, fox: 42 }, 6);
      until(() => P.otter.y < 6.5 * T, 10, "lift up");
      go({ otter: 44, fox: 45 }, 5);
    }],
    ["carrot on the ledge", () => {
      go({ otter: 53, fox: 52 }, 6);
      until(() => has("CARROT"), 3, "carrot");
      go({ otter: 49 }, 4);
      until(() => B.friends >= 1, 3, "carrot home");
      go({ otter: 58, fox: 57 }, 6);
      go({ otter: 62, fox: 61 }, 8); // down off the ledge
    }],
    ["belt + spikes", () => {
      cross("fox", 81, [69, 72, 75]);
      cross("otter", 81, [69, 72, 75]);
      go({ otter: 84, fox: 83 }, 6);
    }],
    ["Bear holds the plate", () => {
      bearSit("otter", 86);
      until(() => gateOpen("B"), 4, "gate B");
      go({ otter: 92, fox: 91 }, 6);
      follow("fox");
    }],
    ["key stack", () => {
      go({ otter: 110, fox: 109 }, 8);
      go({ otter: 116 }, 8, { noJump: true });   // crate under the ledge
      hop("otter", 117);                          // otter on the crate
      go({ fox: 115 });
      hop("fox", 117, { dj: true });              // red panda on the otter
      wait(0.3);
      hop("fox", 119, { dj: true, up: 3.6 });
      until(() => has("KEY"), 3, "key");
      go({ fox: 121 });
    }],
    ["exit", () => {
      go({ otter: 128, fox: 127 }, 10);
      until(() => B.won, 4, "win");
    }],
  ];
};
