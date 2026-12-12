// The pool owns this nonphysical decay value. Even without the shader patch
// its lights remain black, finite and far outside the play area.
export const RESERVED_LIGHT_DECAY = -1;
export const MIN_LIGHT_CAPACITY = 16;

const header = "for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ )";
const start = "#pragma unroll_loop_start";
const end = "#pragma unroll_loop_end";
const marker = "// bcReservedLights";

function group(loop: string, first: number) {
  // Three sorts lights before uploading them. Test all four slots so mixed
  // groups run the original per-light code, including its shadow indices.
  const decay = Array.from(
    { length: 4 },
    (_, offset) => `pointLights[ ${first + offset} ].decay`,
  ).join(", ");
  const body = loop.replace(
    header,
    `for ( int i = ${first}; i < ${first + 4}; i ++ )`,
  );
  return `if (any(notEqual(vec4(${decay}), vec4(${RESERVED_LIGHT_DECAY}.0)))) {
${body}
}`;
}

export function withReservedLightGroups(source: string) {
  if (source.includes(marker)) return source;
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  if (first < 0 || last < 0) return source;
  const loop = source.slice(first, last + end.length);
  if (!loop.includes(header) || !loop.includes("bcPointLightDelta"))
    return source;
  const groups = Array.from({ length: MIN_LIGHT_CAPACITY / 4 }, (_, i) =>
    group(loop, i * 4),
  );
  return source.replace(
    loop,
    `${marker}
#if NUM_POINT_LIGHTS == ${MIN_LIGHT_CAPACITY}
${groups.join("\n")}
#else
${loop}
#endif`,
  );
}
