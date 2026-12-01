// Light match, pass 1: how the room's light has changed since the clean plate
// was captured, on a coarse grid (one texel ≈ 60 px of 1080p video).
//
// When you step into the frame, the webcam's auto exposure and white balance
// shift the whole picture; the plate doesn't follow, and the cloak shows as a
// patch of slightly different tone. Here each texel compares the live video
// with the plate where they show the same thing (the room, outside the mask)
// and stores the ratio live / plate per channel.
//
// You are left out too: pixels far from the plate even after last frame's
// correction aren't room, they're something in front of it.
//
// Output, premultiplied so the blur averages it by weight:
//   rgb = ratio × weight, a = weight

precision highp float;

uniform sampler2D uVideo;
uniform sampler2D uBg;
uniform sampler2D uMask;
uniform sampler2D uPrevGain;
uniform vec2 uCell; // one texel of this grid, in uv

in vec2 vUv;
out vec4 fragColor;

const int N = 6; // N×N samples per texel

void main() {
	vec4 prev = texture(uPrevGain, vUv);
	vec3 gain = prev.a > 0.5 ? prev.rgb : vec3(1.0);

	vec3 live = vec3(0.0);
	vec3 plate = vec3(0.0);
	float weight = 0.0;
	for (int i = 0; i < N; i++) {
		for (int j = 0; j < N; j++) {
			vec2 uv = vUv + ((vec2(i, j) + 0.5) / float(N) - 0.5) * uCell;
			vec3 l = texture(uVideo, uv).rgb;
			vec3 p = texture(uBg, uv).rgb;
			float room = 1.0 - texture(uMask, uv).r;
			float same = 1.0 - smoothstep(0.08, 0.22, length(l - p * gain));
			float w = room * same;
			live += l * w;
			plate += p * w;
			weight += w;
		}
	}
	// ratio of sums, not mean of ratios: dark pixels don't blow it up
	vec3 ratio = clamp((live + 0.01) / (plate + 0.01), 0.5, 2.0);
	weight /= float(N * N);
	fragColor = vec4(ratio * weight, weight);
}
