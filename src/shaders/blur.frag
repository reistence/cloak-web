// A 9-tap Gaussian, once across and once down. Blurs all four channels: the
// mask lives in .r, the light match in rgb + a (see match.frag).
// uStep = one tap's offset in uv (direction × radius / 4 / target size).

precision highp float;

uniform sampler2D uTex;
uniform vec2 uStep;

in vec2 vUv;
out vec4 fragColor;

const float W0 = 0.227027;
const float W1 = 0.1945946;
const float W2 = 0.1216216;
const float W3 = 0.054054;
const float W4 = 0.016216;

vec4 at(float i) {
	return texture(uTex, vUv + uStep * i) + texture(uTex, vUv - uStep * i);
}

void main() {
	fragColor = texture(uTex, vUv) * W0 + at(1.0) * W1 + at(2.0) * W2 + at(3.0) * W3 + at(4.0) * W4;
}
