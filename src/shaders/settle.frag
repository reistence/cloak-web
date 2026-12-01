// Pass 4 of the mask: re-threshold the blurred mask, then blend it with last
// frame's.
//
// Blur + threshold at 0.5 is a cheap open/close: specks smaller than the blur
// radius fall below 0.5 and vanish, holes smaller than it rise above and fill.
// Lowering the threshold grows the mask, which swallows the colored fringe
// around the cloth. The feather fades the edge outward from the threshold, so
// the cloth's own edge pixels are fully covered and the softness falls on the
// room around it, where a blend with the plate is invisible.
//
// The blend with the previous frame stops the edge from flickering. It only
// applies while the mask shrinks: when the cloth moves, the edge in front
// must follow at once (a lagging mask shows a strip of cloth), while the
// edge behind can trail for a few frames, since it only shows more plate.
//
// uSettle = (threshold, feather, response): response 1 = no memory

precision highp float;

uniform sampler2D uTex;
uniform sampler2D uPrev;
uniform vec3 uSettle;

in vec2 vUv;
out vec4 fragColor;

void main() {
	float b = texture(uTex, vUv).r;
	float m = smoothstep(uSettle.x - uSettle.y, uSettle.x, b);
	m = max(m, mix(texture(uPrev, vUv).r, m, uSettle.z));
	fragColor = vec4(vec3(m), 1.0);
}
