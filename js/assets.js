/* ============================================================
   Hulunbuir GT · assets.js
   Local-only asset loading + runtime canvas fallbacks.
   RGBELoader r128 (MIT) is inlined below, no CDN / no external URL.
   ============================================================ */
(function () {
'use strict';
const OR = window.OR = window.OR || {};
const THREE = window.THREE;
if (!THREE) { console.error('[Assets] THREE is missing'); return; }

/* ---- RGBELoader r128 inlined (MIT, three.js authors) ---- */
( function () {

	// http://en.wikipedia.org/wiki/RGBE_image_format

	class RGBELoader extends THREE.DataTextureLoader {

		constructor( manager ) {

			super( manager );
			this.type = THREE.UnsignedByteType;

		} // adapted from http://www.graphics.cornell.edu/~bjw/rgbe.html


		parse( buffer ) {

			const
				/* return codes for rgbe routines */
				//RGBE_RETURN_SUCCESS = 0,
				RGBE_RETURN_FAILURE = - 1,

				/* default error routine.  change this to change error handling */
				rgbe_read_error = 1,
				rgbe_write_error = 2,
				rgbe_format_error = 3,
				rgbe_memory_error = 4,
				rgbe_error = function ( rgbe_error_code, msg ) {

					switch ( rgbe_error_code ) {

						case rgbe_read_error:
							console.error( 'THREE.RGBELoader Read Error: ' + ( msg || '' ) );
							break;

						case rgbe_write_error:
							console.error( 'THREE.RGBELoader Write Error: ' + ( msg || '' ) );
							break;

						case rgbe_format_error:
							console.error( 'THREE.RGBELoader Bad File Format: ' + ( msg || '' ) );
							break;

						default:
						case rgbe_memory_error:
							console.error( 'THREE.RGBELoader: Error: ' + ( msg || '' ) );

					}

					return RGBE_RETURN_FAILURE;

				},

				/* offsets to red, green, and blue components in a data (float) pixel */
				//RGBE_DATA_RED = 0,
				//RGBE_DATA_GREEN = 1,
				//RGBE_DATA_BLUE = 2,

				/* number of floats per pixel, use 4 since stored in rgba image format */
				//RGBE_DATA_SIZE = 4,

				/* flags indicating which fields in an rgbe_header_info are valid */
				RGBE_VALID_PROGRAMTYPE = 1,
				RGBE_VALID_FORMAT = 2,
				RGBE_VALID_DIMENSIONS = 4,
				NEWLINE = '\n',
				fgets = function ( buffer, lineLimit, consume ) {

					const chunkSize = 128;
					lineLimit = ! lineLimit ? 1024 : lineLimit;
					let p = buffer.pos,
						i = - 1,
						len = 0,
						s = '',
						chunk = String.fromCharCode.apply( null, new Uint16Array( buffer.subarray( p, p + chunkSize ) ) );

					while ( 0 > ( i = chunk.indexOf( NEWLINE ) ) && len < lineLimit && p < buffer.byteLength ) {

						s += chunk;
						len += chunk.length;
						p += chunkSize;
						chunk += String.fromCharCode.apply( null, new Uint16Array( buffer.subarray( p, p + chunkSize ) ) );

					}

					if ( - 1 < i ) {

						/*for (i=l-1; i>=0; i--) {
        	byteCode = m.charCodeAt(i);
        	if (byteCode > 0x7f && byteCode <= 0x7ff) byteLen++;
        	else if (byteCode > 0x7ff && byteCode <= 0xffff) byteLen += 2;
        	if (byteCode >= 0xDC00 && byteCode <= 0xDFFF) i--; //trail surrogate
        }*/
						if ( false !== consume ) buffer.pos += len + i + 1;
						return s + chunk.slice( 0, i );

					}

					return false;

				},

				/* minimal header reading.  modify if you want to parse more information */
				RGBE_ReadHeader = function ( buffer ) {

					// regexes to parse header info fields
					const magic_token_re = /^#\?(\S+)/,
						gamma_re = /^\s*GAMMA\s*=\s*(\d+(\.\d+)?)\s*$/,
						exposure_re = /^\s*EXPOSURE\s*=\s*(\d+(\.\d+)?)\s*$/,
						format_re = /^\s*FORMAT=(\S+)\s*$/,
						dimensions_re = /^\s*\-Y\s+(\d+)\s+\+X\s+(\d+)\s*$/,
						// RGBE format header struct
						header = {
							valid: 0,

							/* indicate which fields are valid */
							string: '',

							/* the actual header string */
							comments: '',

							/* comments found in header */
							programtype: 'RGBE',

							/* listed at beginning of file to identify it after "#?". defaults to "RGBE" */
							format: '',

							/* RGBE format, default 32-bit_rle_rgbe */
							gamma: 1.0,

							/* image has already been gamma corrected with given gamma. defaults to 1.0 (no correction) */
							exposure: 1.0,

							/* a value of 1.0 in an image corresponds to <exposure> watts/steradian/m^2. defaults to 1.0 */
							width: 0,
							height: 0
							/* image dimensions, width/height */

						};
					let line, match;

					if ( buffer.pos >= buffer.byteLength || ! ( line = fgets( buffer ) ) ) {

						return rgbe_error( rgbe_read_error, 'no header found' );

					}
					/* if you want to require the magic token then uncomment the next line */


					if ( ! ( match = line.match( magic_token_re ) ) ) {

						return rgbe_error( rgbe_format_error, 'bad initial token' );

					}

					header.valid |= RGBE_VALID_PROGRAMTYPE;
					header.programtype = match[ 1 ];
					header.string += line + '\n';

					while ( true ) {

						line = fgets( buffer );
						if ( false === line ) break;
						header.string += line + '\n';

						if ( '#' === line.charAt( 0 ) ) {

							header.comments += line + '\n';
							continue; // comment line

						}

						if ( match = line.match( gamma_re ) ) {

							header.gamma = parseFloat( match[ 1 ], 10 );

						}

						if ( match = line.match( exposure_re ) ) {

							header.exposure = parseFloat( match[ 1 ], 10 );

						}

						if ( match = line.match( format_re ) ) {

							header.valid |= RGBE_VALID_FORMAT;
							header.format = match[ 1 ]; //'32-bit_rle_rgbe';

						}

						if ( match = line.match( dimensions_re ) ) {

							header.valid |= RGBE_VALID_DIMENSIONS;
							header.height = parseInt( match[ 1 ], 10 );
							header.width = parseInt( match[ 2 ], 10 );

						}

						if ( header.valid & RGBE_VALID_FORMAT && header.valid & RGBE_VALID_DIMENSIONS ) break;

					}

					if ( ! ( header.valid & RGBE_VALID_FORMAT ) ) {

						return rgbe_error( rgbe_format_error, 'missing format specifier' );

					}

					if ( ! ( header.valid & RGBE_VALID_DIMENSIONS ) ) {

						return rgbe_error( rgbe_format_error, 'missing image size specifier' );

					}

					return header;

				},
				RGBE_ReadPixels_RLE = function ( buffer, w, h ) {

					const scanline_width = w;

					if ( // run length encoding is not allowed so read flat
						scanline_width < 8 || scanline_width > 0x7fff || // this file is not run length encoded
      2 !== buffer[ 0 ] || 2 !== buffer[ 1 ] || buffer[ 2 ] & 0x80 ) {

						// return the flat buffer
						return new Uint8Array( buffer );

					}

					if ( scanline_width !== ( buffer[ 2 ] << 8 | buffer[ 3 ] ) ) {

						return rgbe_error( rgbe_format_error, 'wrong scanline width' );

					}

					const data_rgba = new Uint8Array( 4 * w * h );

					if ( ! data_rgba.length ) {

						return rgbe_error( rgbe_memory_error, 'unable to allocate buffer space' );

					}

					let offset = 0,
						pos = 0;
					const ptr_end = 4 * scanline_width;
					const rgbeStart = new Uint8Array( 4 );
					const scanline_buffer = new Uint8Array( ptr_end );
					let num_scanlines = h; // read in each successive scanline

					while ( num_scanlines > 0 && pos < buffer.byteLength ) {

						if ( pos + 4 > buffer.byteLength ) {

							return rgbe_error( rgbe_read_error );

						}

						rgbeStart[ 0 ] = buffer[ pos ++ ];
						rgbeStart[ 1 ] = buffer[ pos ++ ];
						rgbeStart[ 2 ] = buffer[ pos ++ ];
						rgbeStart[ 3 ] = buffer[ pos ++ ];

						if ( 2 != rgbeStart[ 0 ] || 2 != rgbeStart[ 1 ] || ( rgbeStart[ 2 ] << 8 | rgbeStart[ 3 ] ) != scanline_width ) {

							return rgbe_error( rgbe_format_error, 'bad rgbe scanline format' );

						} // read each of the four channels for the scanline into the buffer
						// first red, then green, then blue, then exponent


						let ptr = 0,
							count;

						while ( ptr < ptr_end && pos < buffer.byteLength ) {

							count = buffer[ pos ++ ];
							const isEncodedRun = count > 128;
							if ( isEncodedRun ) count -= 128;

							if ( 0 === count || ptr + count > ptr_end ) {

								return rgbe_error( rgbe_format_error, 'bad scanline data' );

							}

							if ( isEncodedRun ) {

								// a (encoded) run of the same value
								const byteValue = buffer[ pos ++ ];

								for ( let i = 0; i < count; i ++ ) {

									scanline_buffer[ ptr ++ ] = byteValue;

								} //ptr += count;

							} else {

								// a literal-run
								scanline_buffer.set( buffer.subarray( pos, pos + count ), ptr );
								ptr += count;
								pos += count;

							}

						} // now convert data from buffer into rgba
						// first red, then green, then blue, then exponent (alpha)


						const l = scanline_width; //scanline_buffer.byteLength;

						for ( let i = 0; i < l; i ++ ) {

							let off = 0;
							data_rgba[ offset ] = scanline_buffer[ i + off ];
							off += scanline_width; //1;

							data_rgba[ offset + 1 ] = scanline_buffer[ i + off ];
							off += scanline_width; //1;

							data_rgba[ offset + 2 ] = scanline_buffer[ i + off ];
							off += scanline_width; //1;

							data_rgba[ offset + 3 ] = scanline_buffer[ i + off ];
							offset += 4;

						}

						num_scanlines --;

					}

					return data_rgba;

				};

			const RGBEByteToRGBFloat = function ( sourceArray, sourceOffset, destArray, destOffset ) {

				const e = sourceArray[ sourceOffset + 3 ];
				const scale = Math.pow( 2.0, e - 128.0 ) / 255.0;
				destArray[ destOffset + 0 ] = sourceArray[ sourceOffset + 0 ] * scale;
				destArray[ destOffset + 1 ] = sourceArray[ sourceOffset + 1 ] * scale;
				destArray[ destOffset + 2 ] = sourceArray[ sourceOffset + 2 ] * scale;

			};

			const RGBEByteToRGBHalf = function ( sourceArray, sourceOffset, destArray, destOffset ) {

				const e = sourceArray[ sourceOffset + 3 ];
				const scale = Math.pow( 2.0, e - 128.0 ) / 255.0;
				destArray[ destOffset + 0 ] = THREE.DataUtils.toHalfFloat( sourceArray[ sourceOffset + 0 ] * scale );
				destArray[ destOffset + 1 ] = THREE.DataUtils.toHalfFloat( sourceArray[ sourceOffset + 1 ] * scale );
				destArray[ destOffset + 2 ] = THREE.DataUtils.toHalfFloat( sourceArray[ sourceOffset + 2 ] * scale );

			};

			const byteArray = new Uint8Array( buffer );
			byteArray.pos = 0;
			const rgbe_header_info = RGBE_ReadHeader( byteArray );

			if ( RGBE_RETURN_FAILURE !== rgbe_header_info ) {

				const w = rgbe_header_info.width,
					h = rgbe_header_info.height,
					image_rgba_data = RGBE_ReadPixels_RLE( byteArray.subarray( byteArray.pos ), w, h );

				if ( RGBE_RETURN_FAILURE !== image_rgba_data ) {

					let data, format, type;
					let numElements;

					switch ( this.type ) {

						case THREE.UnsignedByteType:
							data = image_rgba_data;
							format = THREE.RGBEFormat; // handled as THREE.RGBAFormat in shaders

							type = THREE.UnsignedByteType;
							break;

						case THREE.FloatType:
							numElements = image_rgba_data.length / 4 * 3;
							const floatArray = new Float32Array( numElements );

							for ( let j = 0; j < numElements; j ++ ) {

								RGBEByteToRGBFloat( image_rgba_data, j * 4, floatArray, j * 3 );

							}

							data = floatArray;
							format = THREE.RGBFormat;
							type = THREE.FloatType;
							break;

						case THREE.HalfFloatType:
							numElements = image_rgba_data.length / 4 * 3;
							const halfArray = new Uint16Array( numElements );

							for ( let j = 0; j < numElements; j ++ ) {

								RGBEByteToRGBHalf( image_rgba_data, j * 4, halfArray, j * 3 );

							}

							data = halfArray;
							format = THREE.RGBFormat;
							type = THREE.HalfFloatType;
							break;

						default:
							console.error( 'THREE.RGBELoader: unsupported type: ', this.type );
							break;

					}

					return {
						width: w,
						height: h,
						data: data,
						header: rgbe_header_info.string,
						gamma: rgbe_header_info.gamma,
						exposure: rgbe_header_info.exposure,
						format: format,
						type: type
					};

				}

			}

			return null;

		}

		setDataType( value ) {

			this.type = value;
			return this;

		}

		load( url, onLoad, onProgress, onError ) {

			function onLoadCallback( texture, texData ) {

				switch ( texture.type ) {

					case THREE.UnsignedByteType:
						texture.encoding = THREE.RGBEEncoding;
						texture.minFilter = THREE.NearestFilter;
						texture.magFilter = THREE.NearestFilter;
						texture.generateMipmaps = false;
						texture.flipY = true;
						break;

					case THREE.FloatType:
						texture.encoding = THREE.LinearEncoding;
						texture.minFilter = THREE.LinearFilter;
						texture.magFilter = THREE.LinearFilter;
						texture.generateMipmaps = false;
						texture.flipY = true;
						break;

					case THREE.HalfFloatType:
						texture.encoding = THREE.LinearEncoding;
						texture.minFilter = THREE.LinearFilter;
						texture.magFilter = THREE.LinearFilter;
						texture.generateMipmaps = false;
						texture.flipY = true;
						break;

				}

				if ( onLoad ) onLoad( texture, texData );

			}

			return super.load( url, onLoadCallback, onProgress, onError );

		}

	}

	THREE.RGBELoader = RGBELoader;

} )();


/* ---- asset table ---- */
const A = {
  ready: false,
  textures: {},
  hdrDay: null,
  hdrNight: null,
  grass: null,
  progress: 0,
  total: 0
};

const EMB = window.__OR_EMBEDDED__ || null;

const DEFS = {
  meadowAlbedo: ['assets/meadow_albedo.png', true, true],
  meadowNormal: ['assets/meadow_normal.png', false, true],
  meadowRough: ['assets/meadow_rough.png', false, true],
  dirtAlbedo: ['assets/dirt_albedo.png', true, true],
  dirtNormal: ['assets/dirt_normal.png', false, true],
  dirtRough: ['assets/dirt_rough.png', false, true],
  skyGolden: ['assets/sky_golden.png', true, false],
  cloudLayer: ['assets/cloud_layer.png', true, true],
  sunGlow: ['assets/sun_glow.png', true, false],
  dust: ['assets/dust.png', true, false],
  smoke: ['assets/smoke.png', true, false],
  birchBark: ['assets/birch_bark.png', true, true],
  foliageAtlas: ['assets/foliage_atlas.png', true, true],
  woodPlank: ['assets/wood_plank.png', true, true],
  yurtFelt: ['assets/yurt_felt.png', true, true],
  wool: ['assets/wool.png', true, true],
  riverNormal: ['assets/river_normal.png', false, true],
  contactShadow: ['assets/contact_shadow.png', true, false],
  cloudShadow: ['assets/cloud_shadow.png', false, true],
  dirtEdgeFade: ['assets/dirt_edge_fade.png', false, false],
  grassCard: ['assets/grass_tuft_card.png', true, false]
};

function fallbackCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  return c;
}

function canvasTexture(c, srgb, repeat, aniso) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.encoding = srgb ? THREE.sRGBEncoding : THREE.LinearEncoding;
  t.anisotropy = aniso || 1;
  return t;
}

function fallbackTexture(key) {
  const S = 512;
  if (key === 'meadowAlbedo') {
    const c = fallbackCanvas(1024, 1024, function (x) {
      x.fillStyle = '#6f783f'; x.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 12000; i++) {
        x.fillStyle = ['#5d6a32', '#83904b', '#a89b5d', '#74824a', '#b7a46b'][i % 5];
        x.fillRect(Math.random() * 1024, Math.random() * 1024, 1 + Math.random() * 4, 2 + Math.random() * 7);
      }
    });
    return canvasTexture(c, true, true, 4);
  }
  if (key === 'meadowNormal' || key === 'dirtNormal' || key === 'riverNormal') {
    const c = fallbackCanvas(256, 256, function (x) {
      x.fillStyle = 'rgb(128,128,255)'; x.fillRect(0, 0, 256, 256);
    });
    return canvasTexture(c, false, true, 1);
  }
  if (key === 'meadowRough' || key === 'dirtRough' || key === 'cloudShadow' || key === 'dirtEdgeFade') {
    const c = fallbackCanvas(256, 256, function (x) {
      if (key === 'dirtEdgeFade') {
        const g = x.createLinearGradient(0, 0, 256, 0);
        g.addColorStop(0, '#fff'); g.addColorStop(1, '#000');
        x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      } else {
        x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2000; i++) { x.fillStyle = Math.random() < 0.5 ? '#aaa' : '#e0e0e0'; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
      }
    });
    return canvasTexture(c, false, key !== 'dirtEdgeFade', 1);
  }
  if (key === 'dirtAlbedo') {
    const c = fallbackCanvas(512, 512, function (x) {
      x.fillStyle = '#6d5c45'; x.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) { x.fillStyle = ['#5b4d3a', '#7f6c51', '#8d7a5e', '#4c4032'][i % 4]; x.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3); }
      x.fillStyle = 'rgba(40,30,20,.25)'; x.fillRect(120, 0, 35, 512); x.fillRect(355, 0, 35, 512);
    });
    return canvasTexture(c, true, true, 4);
  }
  if (key === 'cloudLayer') {
    const c = fallbackCanvas(512, 256, function (x) {
      x.clearRect(0, 0, 512, 256);
      for (let i = 0; i < 24; i++) {
        const g = x.createRadialGradient(0, 0, 0, 0, 0, 40 + Math.random() * 50);
        g.addColorStop(0, 'rgba(255,246,230,.55)'); g.addColorStop(1, 'rgba(255,240,220,0)');
        x.save(); x.translate(Math.random() * 512, 30 + Math.random() * 190); x.scale(1.4, .55);
        x.fillStyle = g; x.beginPath(); x.arc(0, 0, 55, 0, Math.PI * 2); x.fill(); x.restore();
      }
    });
    return canvasTexture(c, true, true, 4);
  }
  if (key === 'sunGlow') {
    const c = fallbackCanvas(256, 256, function (x) {
      const g = x.createRadialGradient(128, 128, 2, 128, 128, 128);
      g.addColorStop(0, 'rgba(255,250,230,1)'); g.addColorStop(.2, 'rgba(255,225,160,.7)'); g.addColorStop(1, 'rgba(255,200,120,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    });
    return canvasTexture(c, true, false, 1);
  }
  if (key === 'dust' || key === 'smoke') {
    const c = fallbackCanvas(128, 128, function (x) {
      const g = x.createRadialGradient(64, 64, 2, 64, 64, 64);
      const col = key === 'dust' ? '170,145,100' : '205,205,205';
      g.addColorStop(0, 'rgba(' + col + ',.6)'); g.addColorStop(1, 'rgba(' + col + ',0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    });
    return canvasTexture(c, true, false, 1);
  }
  if (key === 'contactShadow') {
    const c = fallbackCanvas(256, 128, function (x) {
      const g = x.createRadialGradient(128, 64, 4, 128, 64, 120);
      g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 128);
    });
    return canvasTexture(c, true, false, 1);
  }
  if (key === 'foliageAtlas' || key === 'grassCard') {
    const c = fallbackCanvas(256, 256, function (x) {
      x.clearRect(0, 0, 256, 256);
      for (let i = 0; i < 80; i++) {
        x.fillStyle = 'rgba(' + (50 + Math.random() * 40) + ',' + (80 + Math.random() * 60) + ',25,.8)';
        x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 8, 12 + Math.random() * 35, Math.random() * 3, 0, Math.PI * 2); x.fill();
      }
    });
    return canvasTexture(c, true, false, 1);
  }
  const c = fallbackCanvas(256, 256, function (x) {
    x.fillStyle = '#7a6a52'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2000; i++) { x.fillStyle = 'rgba(0,0,0,.06)'; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  });
  return canvasTexture(c, true, true, 1);
}

function setProgress(done, total) {
  A.progress = done; A.total = total;
  const el = document.getElementById('load');
  if (el) el.textContent = '正在加载草原资产… ' + done + '/' + total;
}

A.load = function (renderer) {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);
  const loader = new THREE.TextureLoader();
  const keys = Object.keys(DEFS);
  const total = keys.length + 3;
  let done = 0;
  const texPromises = keys.map(function (key) {
    const def = DEFS[key];
    return new Promise(function (resolve) {
      const src = (EMB && EMB[def[0]]) ? EMB[def[0]] : def[0];
      loader.load(src, function (tex) {
        tex.wrapS = def[2] ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        tex.wrapT = def[2] ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        tex.encoding = def[1] ? THREE.sRGBEncoding : THREE.LinearEncoding;
        tex.anisotropy = maxAniso;
        A.textures[key] = tex;
        setProgress(++done, total);
        resolve();
      }, undefined, function () {
        A.textures[key] = fallbackTexture(key);
        setProgress(++done, total);
        resolve();
      });
    });
  });
  const hdrPromises = ['assets/sky_golden.hdr', 'assets/sky_night.hdr'].map(function (url, i) {
    return new Promise(function (resolve) {
      const rgbe = new THREE.RGBELoader();
      rgbe.setDataType(THREE.HalfFloatType);
      const hdrSrc = (EMB && EMB[url]) ? EMB[url] : url;
      rgbe.load(hdrSrc, function (tex) {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        if (i === 0) A.hdrDay = tex; else A.hdrNight = tex;
        setProgress(++done, total);
        resolve();
      }, undefined, function () {
        if (i === 0) A.hdrDay = null; else A.hdrNight = null;
        setProgress(++done, total);
        resolve();
      });
    });
  });
  const grassPromise = new Promise(function (resolve) {
    const emb = EMB && EMB['assets/grass_blades.json'];
    if (emb) {
      try { A.grass = typeof emb === 'string' ? JSON.parse(emb) : emb; }
      catch (e) { A.grass = null; }
      setProgress(++done, total);
      resolve();
      return;
    }
    fetch('assets/grass_blades.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('grass json ' + r.status); return r.json(); })
      .then(function (j) { A.grass = j; })
      .catch(function () { A.grass = null; })
      .then(function () { setProgress(++done, total); resolve(); });
  });

  return Promise.all(texPromises.concat(hdrPromises).concat([grassPromise])).then(function () {
    if (!A.hdrDay && A.textures.meadowAlbedo) {
      /* no HDR: use the baked LDR sky as an equirect env fallback */
    }
    A.ready = true;
    return A;
  });
};

OR.Assets = A;
})();
