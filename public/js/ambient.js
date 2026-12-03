/**
 * Momentum — Ambient WebGL atmosphere for the dashboard.
 * Classic script: shares global scope with the other files in /js, loaded in order by index.html.
 */

// ==========================================================================
// 27. LIGHTWEIGHT NATIVE WEBGL ATMOSPHERIC SHADER ENGINE
// ==========================================================================
class AmbientCanvas {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.gl = this.canvas.getContext("webgl", { alpha: true, powerPreference: "low-power" });
    if (!this.gl) {
      console.warn("WebGL not supported; defaulting to CSS atmosphere.");
      return;
    }

    this.mouse = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 };
    this.time = 0;
    this.isRunning = false;
    this.animationFrameId = null;
    const appShellEl = document.getElementById("appShell");
    this.hiddenByShell = Boolean(appShellEl && appShellEl.hidden);

    this.init();
  }

  init() {
    const gl = this.gl;

    const vsSource = `
      attribute vec2 a_position;
      varying vec2 v_uv;
      void main() {
        v_uv = (a_position + 1.0) * 0.5;
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform vec2 u_resolution;
      uniform vec2 u_mouse;
      uniform float u_time;
      uniform float u_is_dark;
      uniform vec3 u_dark_a;
      uniform vec3 u_dark_b;
      uniform vec3 u_light_base;
      uniform vec3 u_light_a;
      uniform vec3 u_light_b;
      varying vec2 v_uv;

      void main() {
        vec2 uv = gl_FragCoord.xy / u_resolution;
        vec2 mouse = u_mouse;

        float t = u_time * 0.12;
        
        vec2 p1 = vec2(0.25 + 0.15 * sin(t * 0.6), 0.75 + 0.15 * cos(t * 0.5));
        p1 += (mouse - 0.5) * 0.08;
        float d1 = length(uv - p1);
        float w1 = smoothstep(0.85, 0.0, d1);

        vec2 p2 = vec2(0.8 + 0.12 * cos(t * 0.7), 0.25 + 0.12 * sin(t * 0.4));
        p2 += (mouse - 0.5) * 0.06;
        float d2 = length(uv - p2);
        float w2 = smoothstep(0.75, 0.0, d2);

        vec2 p3 = vec2(0.5 + 0.2 * sin(t * 0.3), 0.5 + 0.15 * cos(t * 0.4));
        float d3 = length(uv - p3);
        float w3 = smoothstep(0.9, 0.0, d3);

        // Obsidian-graphite base tinted subtly by the active accent preset
        vec3 darkBase = vec3(0.035, 0.043, 0.051);
        vec3 darkCol = darkBase;
        darkCol += u_dark_a * (w1 * 0.18);
        darkCol += u_dark_b * (w2 * 0.14);
        darkCol += mix(u_dark_a, u_dark_b, 0.5) * (w3 * 0.06);
        darkCol = min(darkCol, vec3(1.0));

        // Light mode: cool stone mist tinted by active accent (never clips to harsh white)
        vec3 lightCol = u_light_base;
        lightCol = mix(lightCol, u_light_a, w1 * 0.36);
        lightCol = mix(lightCol, u_light_b, w2 * 0.28);
        lightCol = mix(lightCol, mix(u_light_a, u_light_b, 0.5), w3 * 0.18);

        vec3 col = mix(lightCol, darkCol, u_is_dark);

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const program = this.createProgram(gl, vsSource, fsSource);
    if (!program) return;
    this.program = program;

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const positionLocation = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    this.uResolution = gl.getUniformLocation(program, "u_resolution");
    this.uMouse = gl.getUniformLocation(program, "u_mouse");
    this.uTime = gl.getUniformLocation(program, "u_time");
    this.uIsDark = gl.getUniformLocation(program, "u_is_dark");
    this.uDarkA = gl.getUniformLocation(program, "u_dark_a");
    this.uDarkB = gl.getUniformLocation(program, "u_dark_b");
    this.uLightBase = gl.getUniformLocation(program, "u_light_base");
    this.uLightA = gl.getUniformLocation(program, "u_light_a");
    this.uLightB = gl.getUniformLocation(program, "u_light_b");

    this.resize();
    window.addEventListener("resize", () => {
      this.resize();
      if (!this.isRunning && !this.hiddenByShell) this.draw();
    });

    window.addEventListener("mousemove", (e) => {
      if (this.hiddenByShell || !this.isRunning) return;
      this.mouse.targetX = e.clientX / window.innerWidth;
      this.mouse.targetY = 1.0 - e.clientY / window.innerHeight;
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stop();
      } else if (!this.hiddenByShell && !this.reducedMotion) {
        this.start();
      }
    });

    if (this.hiddenByShell) {
      this.stop();
    } else if (this.reducedMotion) {
      this.renderStatic();
    } else {
      this.start();
    }
  }

  createShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  createProgram(gl, vsSource, fsSource) {
    const vs = this.createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fs = this.createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  resize() {
    if (!this.canvas || !this.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.floor(window.innerWidth * dpr);
    const height = Math.floor(window.innerHeight * dpr);

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.gl.viewport(0, 0, width, height);
    }
  }

  start() {
    if (this.isRunning || this.hiddenByShell || !this.gl || !this.program) return;
    this.isRunning = true;
    let lastTime = performance.now();

    const loop = (currentTime) => {
      if (!this.isRunning) return;
      const delta = Math.min((currentTime - lastTime) / 1000, 0.1);
      lastTime = currentTime;

      this.time += delta;
      this.mouse.x += (this.mouse.targetX - this.mouse.x) * 0.04;
      this.mouse.y += (this.mouse.targetY - this.mouse.y) * 0.04;

      this.draw();
      this.animationFrameId = requestAnimationFrame(loop);
    };

    this.animationFrameId = requestAnimationFrame(loop);
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  pauseForHidden() {
    this.hiddenByShell = true;
    this.stop();
  }

  resumeForVisible() {
    this.hiddenByShell = false;
    this.resize();
    if (this.reducedMotion) {
      this.renderStatic();
    } else if (!document.hidden) {
      this.start();
    }
  }

  redrawForTheme() {
    if (!this.gl || !this.program) return;
    this.draw();
  }

  renderStatic() {
    this.time = 1.0;
    this.draw();
  }

  draw() {
    const gl = this.gl;
    if (!gl || !this.program) return;

    gl.useProgram(this.program);
    gl.uniform2f(this.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uMouse, this.mouse.x, this.mouse.y);
    gl.uniform1f(this.uTime, this.time);

    const isDark = document.documentElement.getAttribute("data-theme") === "dark" ? 1.0 : 0.0;
    gl.uniform1f(this.uIsDark, isDark);

    const accent = document.documentElement.getAttribute("data-accent") || "teal";
    const palettes = {
      teal: {
        da: [0.18, 0.76, 0.71],
        db: [0.34, 0.48, 0.82],
        lb: [0.905, 0.922, 0.918],
        la: [0.70, 0.88, 0.85],
        lc: [0.78, 0.85, 0.92]
      },
      forest: {
        da: [0.27, 0.78, 0.52],
        db: [0.22, 0.62, 0.66],
        lb: [0.908, 0.922, 0.910],
        la: [0.73, 0.88, 0.78],
        lc: [0.76, 0.87, 0.86]
      },
      cobalt: {
        da: [0.40, 0.62, 0.97],
        db: [0.24, 0.74, 0.82],
        lb: [0.906, 0.916, 0.934],
        la: [0.74, 0.83, 0.96],
        lc: [0.74, 0.88, 0.92]
      },
      copper: {
        da: [0.94, 0.51, 0.32],
        db: [0.30, 0.66, 0.62],
        lb: [0.914, 0.904, 0.886],
        la: [0.93, 0.77, 0.68],
        lc: [0.76, 0.86, 0.83]
      }
    };
    const pal = palettes[accent] || palettes.teal;
    gl.uniform3fv(this.uDarkA, pal.da);
    gl.uniform3fv(this.uDarkB, pal.db);
    gl.uniform3fv(this.uLightBase, pal.lb);
    gl.uniform3fv(this.uLightA, pal.la);
    gl.uniform3fv(this.uLightB, pal.lc);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
