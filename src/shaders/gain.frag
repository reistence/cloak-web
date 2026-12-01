// Light match, pass 2: turns the blurred, weighted ratios into the gain the
// plate is multiplied by, and eases it in over a few frames.
//
// Where nothing usable was nearby (the cloak covers a big area, you stand in
// front of the rest) the weight is ~0 and last frame's gain is kept.
//
// Output: rgb = gain per channel, a = 1 once written (0 = never written,
// so the first frame after a capture starts from 1).

precision highp float;

uniform sampler2D uTex;
uniform sampler2D uPrev;
uniform float uResponse;

in vec2 vUv;
out vec4 fragColor;

void main() {
	vec4 s = texture(uTex, vUv);
	vec4 prev = texture(uPrev, vUv);
	vec3 before = prev.a > 0.5 ? prev.rgb : vec3(1.0);
	vec3 now = s.a > 1e-4 ? s.rgb / s.a : before;
	float confidence = smoothstep(0.01, 0.1, s.a);
	fragColor = vec4(mix(before, now, uResponse * confidence), 1.0);
}
