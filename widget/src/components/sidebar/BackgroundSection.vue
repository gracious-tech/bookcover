
<template lang="pug">

//- Background image
div(class="flex flex-col gap-1")
    label(class="text-xs font-semibold tracking-[0.02em] mb-1") {{ t('background.image_label') }}

    //- Trigger + suggested images and upload/paste buttons
    div(class="flex gap-1 items-center")
        div(class="flex items-center gap-1")
            button(
                v-if="has_active_bg"
                type="button"
                class="flex rounded border border-default overflow-hidden cursor-pointer shrink-0 hover:opacity-80 transition-opacity"
                :aria-label="t('background.choose_suggested_aria')"
                @click="bg_picker_open = true"
            )
                img(
                    v-if="bg_image_url"
                    :src="bg_image_url"
                    :alt="t('background.current_image_alt')"
                    class="w-12 h-12 object-cover block"
                )
                div(
                    v-else-if="selected_vector_bg"
                    class="w-12 h-12 block"
                    :style="{backgroundColor: effective_bg_color, backgroundImage: get_vector_preview_url(selected_vector_bg, effective_bg_color), backgroundSize: 'cover', backgroundPosition: 'right center'}"
                )
            button(
                type="button"
                class="flex rounded border border-default overflow-hidden cursor-pointer shrink-0 hover:opacity-80 transition-opacity"
                :aria-label="t('background.choose_suggested_aria')"
                @click="bg_picker_open = true"
            )
                img(
                    v-for="bg in PREVIEW_BGS"
                    :key="bg"
                    :src="bg_thumb_url(bg)"
                    :class="has_active_bg ? 'w-6 h-6 object-cover block' : 'w-12 h-12 object-cover block'"
                    :alt="bg"
                )
        label(class="cursor-pointer")
            input(type="file" accept=".jpg,.jpeg,.png,.webp" class="sr-only" @change="on_image_change")
            UButton(as="span" color="neutral" variant="outline" size="sm") {{ t('background.upload_button') }}
        UButton(v-if="can_paste" type="button" color="neutral" variant="outline" size="sm" @click="on_paste_click") {{ t('background.paste_button') }}
        UButton(
            v-if="has_active_bg"
            type="button"
            color="neutral"
            variant="ghost"
            size="md"
            icon="material-symbols:close"
            class="ms-2"
            :aria-label="t('background.remove_image_aria')"
            @click="clear_background()"
        )

    //- Why Paste found nothing (no clipboard access, or no image on it)
    p(v-if="paste_error" class="text-xs ms-1 mt-1 text-red-600 dark:text-red-400" role="status") {{ paste_error }}
    //- Why the image just added was turned away (this browser can't decode it)
    p(v-if="bg_image_error" class="text-xs ms-1 mt-1 text-red-600 dark:text-red-400" role="status") {{ bg_image_error }}

    //- Inline resolution warning — short label, click opens the full-detail dialog
    button(
        v-if="bg_dpi_warning"
        type="button"
        class="text-sm flex items-center gap-1 cursor-pointer hover:underline w-fit ms-1 mt-1"
        :class="dpi_warning_class"
        @click="low_res_dialog_open = true"
    )
        UIcon(:name="dpi_warning_icon" class="w-3.5 h-3.5 shrink-0")
        span {{ dpi_warning_short }}

    //- Picker dialog — Photos, Illustrations and the Bible collection, in tabs,
    //- each big enough to compare many at once. Uploading and pasting stay in the sidebar
    SidebarPickerDialog(
        v-model:open="bg_picker_open"
        :title="t('background.image_dialog_title')"
        :fill="bg_tab === 'collection'"
    )
        //- Photos, preceded by the embed host's own suggestions when it sent any
        div(v-if="bg_tab === 'photos'" class="flex flex-col gap-4")
            //- Host-supplied suggestions — images the embedding app offers (typically ones the
            //- user already used on their other covers). The url is a thumbnail source only;
            //- clicking asks the host for the real bytes. See BgSuggestion in embed_types.ts
            div(v-if="bg_suggestions.length")
                label(class="text-xs font-semibold tracking-[0.02em] mb-1.5 block") {{ t('background.recent_label') }}
                div(class="grid gap-1.5" style="grid-template-columns: repeat(auto-fill, minmax(140px, 1fr))")
                    button(
                        v-for="s in bg_suggestions"
                        :key="s.id"
                        type="button"
                        class="relative aspect-4/3 rounded border-2 overflow-hidden touch-manipulation transition-transform duration-100"
                        :class="suggestion_tile_class(s.id)"
                        :disabled="pending_suggestion_id === s.id"
                        :title="s.label"
                        @click="select_bg_suggestion(s.id)"
                    )
                        //- A url the host got wrong shouldn't leave an empty box — fall back to
                        //- the label so the tile is still identifiable and still clickable
                        img(
                            v-if="!broken_suggestions.has(s.id)"
                            :src="s.url"
                            :alt="s.label ?? t('background.recent_label')"
                            referrerpolicy="no-referrer"
                            loading="lazy"
                            class="w-full h-full object-cover block"
                            @error="broken_suggestions.add(s.id)"
                        )
                        span(
                            v-else
                            class="w-full h-full flex items-center justify-center px-2 text-xs text-muted text-center bg-elevated"
                        ) {{ s.label ?? t('background.recent_label') }}
                        span(
                            v-if="pending_suggestion_id === s.id"
                            class="absolute inset-0 flex items-center justify-center bg-(--ui-bg)/60"
                        )
                            UIcon(name="material-symbols:progress-activity" class="w-5 h-5 animate-spin")
                p(
                    v-if="failed_suggestion_id"
                    class="text-xs mt-1.5 text-red-600 dark:text-red-400"
                ) {{ t('background.suggestion_failed') }}

            div(:class="bg_suggestions.length ? 'pt-3 border-t border-default' : ''")
                //- Headed only when it follows the suggestions (the tab names it otherwise)
                label(v-if="bg_suggestions.length" class="text-xs font-semibold tracking-[0.02em] mb-1.5 block") {{ t('background.photos_label') }}
                div(class="grid gap-1.5" style="grid-template-columns: repeat(auto-fill, minmax(140px, 1fr))")
                    button(
                        v-for="bg in BACKGROUNDS"
                        :key="bg"
                        type="button"
                        class="aspect-4/3 rounded border-2 overflow-hidden cursor-pointer touch-manipulation transition-transform duration-100 hover:scale-[1.05]"
                        :class="form.bg_image_builtin === bg ? 'border-(--ui-text)' : 'border-transparent'"
                        :data-bg-builtin="bg"
                        @mouseenter="prefetch_bg(bg)"
                        @mouseleave="cancel_prefetch_bg()"
                        @click="select_suggested_bg(bg)"
                    )
                        img(:src="bg_thumb_url(bg)" class="w-full h-full object-cover block")

        //- Vector illustrations
        div(v-else-if="bg_tab === 'illustrations'")
            p(class="text-xs text-muted mb-3") {{ t('background.vector_color_note') }}

            //- Duplicate of the background color controls below — colocated here so the
            //- color can be tuned while watching its effect on the illustrations, without leaving
            //- the dialog. Gradient is deliberately omitted (vector illustrations don't use it)
            div(class="flex items-center gap-[12px] mb-3")
                label(
                    class="relative w-[40px] h-[40px] rounded swatch-border cursor-pointer overflow-hidden shrink-0 block"
                    :style="{background: form.bg_color ?? effective_bg_color}"
                )
                    input(
                        type="text"
                        data-coloris
                        readonly
                        :value="form.bg_color ?? effective_bg_color"
                        class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        @input="on_bg_color_input"
                    )
                    span(
                        v-if="!form.bg_color"
                        class="absolute inset-0 flex items-center justify-center text-[10px] font-semibold uppercase pointer-events-none"
                        :style="{color: bg_color_preview_contrast}"
                    ) {{ t('common.auto') }}
                div(class="flex flex-col gap-[6px]")
                    div(v-for="row in primary_swatch_rows" :key="row[0].value" class="flex items-center gap-[6px]")
                        button(
                            v-for="swatch in row"
                            :key="swatch.value"
                            type="button"
                            class="w-[24px] h-[24px] rounded-full border-2 p-0 cursor-pointer shrink-0 transition-transform duration-100 hover:scale-[1.15] outline-offset-2 border-[#666666] dark:border-[#999999]"
                            :class="form.bg_color === swatch.value ? 'outline-2 outline-solid outline-(--ui-text)' : ''"
                            :style="{background: swatch.display}"
                            :data-swatch="swatch.value"
                            @click="form.bg_color = swatch.value"
                        )

            div(class="grid gap-1.5" style="grid-template-columns: repeat(3, 1fr)")
                button(
                    v-for="v in VECTOR_BACKGROUNDS"
                    :key="v.id"
                    type="button"
                    class="aspect-2/3 rounded border-2 overflow-hidden cursor-pointer touch-manipulation transition-transform duration-100 hover:scale-[1.05]"
                    :class="form.bg_vector_id === v.id ? 'border-(--ui-text)' : 'border-transparent'"
                    :style="{backgroundColor: effective_bg_color, backgroundImage: get_vector_preview_url(v, effective_bg_color), backgroundSize: 'cover', backgroundRepeat: 'no-repeat', backgroundPosition: 'right center'}"
                    :title="v.name"
                    :data-vector-id="v.id"
                    @click="select_vector_bg(v.id)"
                )

        //- The Bible collection's chooser, kept loaded while other tabs show so the user's place
        //- in it survives switching
        CollectionChooser(v-if="collection_visited" v-show="bg_tab === 'collection'"
            :settings="bg_collection")

        //- Pinned under the title, stays in view while the grids below scroll. The coverage
        //- buttons are hidden on mobile since the dialog is full-screen there and they duplicate
        //- the always-visible coverage row below the trigger (BackgroundSection.vue's own)
        template(#header-extra)
            div(class="flex flex-col gap-3")
                //- Solid pills across the dialog, so the tabs beyond Photos aren't missed
                UTabs(v-model="bg_tab" :items="bg_tabs" :content="false" variant="pill" color="primary" class="w-full" :ui="{list: 'bg-(--ui-bg-accented)', trigger: 'data-[state=inactive]:text-(--ui-text) font-semibold'}")
                CoverageButtons(v-if='has_bg_image && !is_mobile')

        //- Inline with Done. The dialog covers the sidebar's own copies of these messages, and
        //- the resolution warning is how an image picked here is warned about (see the
        //- low-resolution check below)
        template(#footer-start)
            span(v-if="bg_image_error" class="text-xs ms-1 text-red-600 dark:text-red-400" role="status") {{ bg_image_error }}
            button(
                v-else-if="bg_dpi_warning"
                type="button"
                class="text-xs flex items-center gap-1 cursor-pointer hover:underline ms-1 text-start"
                :class="dpi_warning_class"
                @click="low_res_dialog_open = true"
            )
                UIcon(:name="dpi_warning_icon" class="w-3.5 h-3.5 shrink-0")
                span {{ dpi_warning_short }}


//- Background image coverage — hidden for vector backgrounds (always full-wrap, forced by the generator)
div(v-if='has_bg_image' class="flex flex-col gap-1")
    div(class="text-xs font-semibold tracking-[0.02em] mb-2") {{ t('background.position_label') }}
    CoverageButtons(with_options)


//- Background color
div(class="flex flex-col gap-1")
    label(class="text-xs font-semibold tracking-[0.02em] mb-1") {{ t('background.color_label') }}
    div(class="flex items-center gap-[12px]")

        //- Preview swatch: a plain styled div carries the visible color/text so it paints in
        //- normal DOM order. The actual input is invisible and just relays clicks
        label(
            class="relative w-[40px] h-[40px] rounded swatch-border cursor-pointer overflow-hidden shrink-0 block"
            :style="{background: form.bg_color ?? effective_bg_color}"
        )
            input(
                type="text"
                data-coloris
                readonly
                :value="form.bg_color ?? effective_bg_color"
                class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                @input="on_bg_color_input"
            )
            //- "auto" label shown while no manual color is set
            span(
                v-if="!form.bg_color"
                class="absolute inset-0 flex items-center justify-center text-[10px] font-semibold uppercase pointer-events-none"
                :style="{color: bg_color_preview_contrast}"
            ) {{ t('common.auto') }}

        div(class="flex flex-col gap-[6px]")
            div(v-for="row in primary_swatch_rows" :key="row[0].value" class="flex items-center gap-[6px]")
                button(
                    v-for="swatch in row"
                    :key="swatch.value"
                    type="button"
                    class="w-[24px] h-[24px] rounded-full border-2 p-0 cursor-pointer shrink-0 transition-transform duration-100 hover:scale-[1.15] outline-offset-2 border-[#666666] dark:border-[#999999]"
                    :class="form.bg_color === swatch.value ? 'outline-2 outline-solid outline-(--ui-text)' : ''"
                    :style="{background: swatch.display}"
                    :data-swatch="swatch.value"
                    @click="form.bg_color = swatch.value"
                )

        //- Reset to auto (complements the background image, white if none) — disabled once
        //- already in auto mode, matching the disabled-when-active pattern elsewhere in the form
        UButton(
            type="button"
            color="neutral"
            variant="outline"
            size="sm"
            :disabled="!form.bg_color"
            class="shrink-0"
            @click="form.bg_color = null"
        ) {{ t('common.auto') }}


//- Background gradient toggle, unavailable (and shown off) behind a painted or torn picture. A
//- disabled control gets no hover events, so the reason is the wrapper's tooltip, with the
//- checkbox letting the pointer through to it
div(
    class="flex items-center gap-2 pt-0.5"
    :class="gradient_allowed_here ? '' : 'cursor-not-allowed'"
    :title="gradient_allowed_here ? undefined : t('background.gradient_unavailable')"
)
    UCheckbox(
        :model-value="form.bg_color_gradient && gradient_allowed_here"
        :disabled="!gradient_allowed_here"
        :label="t('background.gradient_checkbox')"
        :class="gradient_allowed_here ? '' : 'pointer-events-none'"
        :ui="{base: 'border-1 border-gray-400'}"
        @update:model-value="form.bg_color_gradient = $event === true"
    )


//- Spine color
div(class="flex flex-col gap-1")
    ColorPicker(
        v-model="form.spine_color"
        :label="t('background.spine_color_label')"
        clear_mode="none"
    )


//- Pattern
div(class="flex flex-col gap-1")
    label(class="text-xs font-semibold tracking-[0.02em] mb-1") {{ t('background.pattern_label') }}
    div(class="flex items-center gap-[5px]")
        //- Trigger: square swatch showing the selected border or pattern, or a "+" placeholder
        div(
            v-if="selected_border"
            class="w-10 h-10 rounded swatch-border cursor-pointer shrink-0 p-0.5"
            :style="{backgroundColor: effective_bg_color}"
            @click="pattern_picker_open = true"
        )
            div(class="w-full h-full" :style="get_border_preview_style(selected_border, pattern_preview_fill)")
        div(
            v-else-if="get_selected_pattern()"
            class="w-10 h-10 rounded swatch-border cursor-pointer shrink-0"
            :style="{backgroundColor: effective_bg_color, backgroundImage: get_preview_url(get_selected_pattern(), pattern_preview_fill), backgroundSize: get_preview_size(get_selected_pattern())}"
            @click="pattern_picker_open = true"
        )
        //- Placeholder when no pattern selected: 4 example swatches + label
        button(v-else type="button" class="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity" :aria-label="t('background.choose_pattern_aria')" @click="pattern_picker_open = true")
            div(class="flex rounded border border-default overflow-hidden shrink-0 gap-1")
                div(
                    v-for="pat in PREVIEW_PATTERNS"
                    :key="pat.id"
                    class="w-10 h-10 shrink-0"
                    :style="{backgroundColor: effective_bg_color, backgroundImage: get_preview_url(pat, pattern_thumb_fill), backgroundSize: get_preview_size(pat)}"
                )
            span(class="text-sm text-muted ps-2") {{ t('background.choose_pattern_placeholder') }}

        //- Picker dialog: a grid of the borders (frames round the front face), then one of all the
        //- patterns, each under a subheading styled like the icon picker's groups. A tile's outline
        //- alone gets lost against a busy pattern, so the selected tile also gets an offset ring
        //- and a check badge in its corner
        SidebarPickerDialog(v-model:open="pattern_picker_open" :title="t('background.pattern_dialog_title')")
            div(class="flex flex-col gap-4")
                div
                    label(class="text-xs font-semibold tracking-[0.02em] mb-1.5 block") {{ t('background.frames_heading') }}
                    div(class="grid gap-2" style="grid-template-columns: repeat(3, 1fr)")
                        button(
                            v-for="border in BORDER_TILES"
                            :key="border.pattern_id"
                            type="button"
                            class="relative w-full aspect-square cursor-pointer rounded border-2 p-1.5"
                            :class="form.pattern_id === border.pattern_id ? 'border-(--ui-text) outline-2 outline-solid outline-offset-2 outline-(--ui-text)' : 'border-default'"
                            :aria-pressed="form.pattern_id === border.pattern_id"
                            :title="border.name"
                            :style="{backgroundColor: effective_bg_color}"
                            @click="select_pattern(border.pattern_id)"
                        )
                            div(class="w-full h-full" :style="get_border_preview_style(border, pattern_thumb_fill)")
                            span(
                                v-if="form.pattern_id === border.pattern_id"
                                class="absolute top-1 end-1 flex items-center justify-center w-6 h-6 rounded-full bg-primary text-white shadow-md ring-2 ring-white"
                            )
                                UIcon(name="material-symbols:check-rounded" class="w-4 h-4")
                div
                    label(class="text-xs font-semibold tracking-[0.02em] mb-1.5 block") {{ t('background.patterns_heading') }}
                    div(class="grid gap-2" style="grid-template-columns: repeat(3, 1fr)")
                        button(
                            v-for="pat in PATTERNS"
                            :key="pat.id"
                            type="button"
                            class="relative w-full aspect-square cursor-pointer rounded border-2"
                            :class="form.pattern_id === pat.id ? 'border-(--ui-text) outline-2 outline-solid outline-offset-2 outline-(--ui-text)' : 'border-default'"
                            :aria-pressed="form.pattern_id === pat.id"
                            :title="pat.name"
                            :style="{backgroundColor: effective_bg_color, backgroundImage: get_preview_url(pat, pattern_thumb_fill), backgroundSize: get_preview_size(pat)}"
                            @click="select_pattern(pat.id)"
                        )
                            span(
                                v-if="form.pattern_id === pat.id"
                                class="absolute top-1 end-1 flex items-center justify-center w-6 h-6 rounded-full bg-primary text-white shadow-md ring-2 ring-white"
                            )
                                UIcon(name="material-symbols:check-rounded" class="w-4 h-4")

            //- Pinned under the title, stays in view while the grid above scrolls — hidden on
            //- mobile since it duplicates the always-visible slider/swatch below the trigger
            template(#header-extra)
                div(v-if="form.pattern_id && !is_mobile" class="flex items-center gap-2")
                    //- A border has no size option, so the scale is disabled while one is chosen
                    LogSlider(
                        v-model="form.pattern_scale"
                        :min="0.2"
                        :max="5"
                        log
                        suffix="x"
                        class="flex-1"
                        :disabled="!!selected_border"
                    )
                    ColorSwatch(v-model="form.pattern_color" clearable)

        //- Duplicate scale slider + color swatch, also shown in the sidebar row so they're
        //- adjustable without opening the dialog
        template(v-if="form.pattern_id")
            LogSlider(
                v-model="form.pattern_scale"
                :min="0.2"
                :max="5"
                log
                suffix="x"
                class="flex-1"
                :disabled="!!selected_border"
            )
            ColorSwatch(v-model="form.pattern_color" clearable)

        //- Clear button (only visible when a pattern is selected)
        UButton(
            v-if="form.pattern_id"
            type="button"
            color="neutral"
            variant="ghost"
            size="md"
            icon="material-symbols:close"
            :aria-label="t('background.remove_pattern_aria')"
            @click="form.pattern_id = null"
        )

//- Icon
div(class="flex flex-col gap-1")
    label(class="text-xs font-semibold tracking-[0.02em]") {{ t('background.icon_label') }}
    div(class="flex items-center gap-1.25")
        //- Trigger: 4 example thumbnails, or the selected icon preview
        button(
            type="button"
            class="flex items-center gap-2 cursor-pointer min-w-0 hover:opacity-80"
            :aria-label="t('background.choose_icon_placeholder')"
            @click="icon_picker_open = true"
        )
            div(class="flex overflow-hidden shrink-0 gap-1")
                template(v-if="!form.icon_id")
                    img(
                        v-for="ic in PREVIEW_ICONS"
                        :key="ic.id"
                        :src="ic.url"
                        :alt="ic.id"
                        class="w-10 h-10 p-1 shrink-0"
                        :style="is_dark ? 'filter: brightness(0) invert(1)' : ''"
                    )
                div(v-else class="relative shrink-0")
                    img(
                        v-if="icon_preview_status !== 'invalid'"
                        :src="selected_icon_url"
                        :alt="form.icon_id"
                        class="w-10 h-10 p-1 shrink-0"
                        :style="is_dark ? 'filter: brightness(0) invert(1)' : ''"
                        @load="icon_preview_status = 'valid'"
                        @error="icon_preview_status = 'invalid'"
                    )
                    UIcon(
                        v-else
                        name="material-symbols:error"
                        class="w-10 h-10 p-2 shrink-0 text-red-600 dark:text-red-400"
                    )
            span(v-if='!form.icon_id' class="text-sm text-muted") {{ t('background.choose_icon_placeholder') }}

        //- Picker dialog: grid of all icons, custom id field, and Iconify help
        SidebarPickerDialog(v-model:open="icon_picker_open" :title="t('background.icon_dialog_title')")
            div(class="flex flex-col gap-4")
                div(v-for="group in ICON_GROUPS" :key="group.id")
                    label(class="text-xs font-semibold tracking-[0.02em] mb-1.5 block") {{ t(`icon_categories.${group.id}`) }}
                    div(class="grid gap-1.5" style="grid-template-columns: repeat(4, 1fr)")
                        button(
                            v-for="ic in group.icons"
                            :key="ic.id"
                            type="button"
                            class="aspect-square rounded border-2 p-2 cursor-pointer touch-manipulation hover:bg-accented"
                            :class="form.icon_id === ic.id ? 'border-primary' : 'border-transparent'"
                            :aria-pressed="form.icon_id === ic.id"
                            :title="ic.id"
                            @click="select_icon(ic.id)"
                        )
                            img(:src="ic.url" loading="lazy" class="w-full h-full" :alt="ic.id" :style="is_dark ? 'filter: brightness(0) invert(1)' : ''")

            div(class="mt-4 pt-4 border-t border-default flex flex-col gap-3 text-sm")
                //- Inlined Iconify help (formerly a separate "More" button + modal)
                p {{ t('iconify_help.intro') }}
                div(class="flex flex-col gap-2")
                    p(class="font-semibold") {{ t('iconify_help.instructions_heading') }}
                    ol(class="flex flex-col gap-1.5 list-decimal list-inside text-(--ui-text-muted)")
                        li
                            | {{ t('iconify_help.step1') }}
                            div(class="mt-1.5 list-none")
                                UButton(
                                    as="a"
                                    :href="ICONIFY_SITE"
                                    target="_blank"
                                    rel="noopener"
                                    color="neutral"
                                    variant="subtle"
                                    size="sm"
                                    trailing-icon="material-symbols:open-in-new"
                                ) {{ t('iconify_help.open_button') }}
                        li
                            | {{ t('iconify_help.step2') }}
                        li
                            | {{ t('iconify_help.step3_prefix') }}{{ t('iconify_help.step3_prefix') ? ' ' : '' }}
                            code(class="font-mono bg-(--ui-bg-elevated) px-1 rounded text-xs") collection:icon-name
                            | {{ t('iconify_help.step3_suffix') }}
                        li
                            | {{ t('iconify_help.step4') }}

                //- Custom Iconify id — same field/behavior as before, now with inline
                //- existence verification
                //- DECISION: this is Iconify-id-only, deliberately no file upload for a
                //- user's own SVG icon — someone wanting that much control may as well upload
                //- it as a background image instead. Don't add icon-upload UI without
                //- revisiting this decision with the user first (see icon_cache.ts)
                div(class="flex flex-col gap-1")
                    label(class="text-xs font-semibold tracking-[0.02em]") {{ t('background.custom_icon_label') }}
                    div(class="flex items-center gap-2")
                        input(
                            :value="form.icon_id ?? ''"
                            type="text"
                            :placeholder="t('background.icon_input_placeholder')"
                            class="flex-1 text-xs px-2 py-1.5 border border-default rounded-md bg-default outline-none min-w-0"
                            @input="on_custom_icon_input"
                        )
                        UIcon(
                            v-if="icon_id_status"
                            :name="icon_id_status_icon"
                            class="w-3.5 h-3.5 shrink-0"
                            :class="icon_id_status_class"
                            :data-icon-status="icon_id_status"
                        )

            //- Pinned under the title, stays in view while the groups/help below scroll —
            //- hidden on mobile since it duplicates the always-visible slider/swatch below
            template(#header-extra)
                div(v-if="form.icon_id && !is_mobile" class="flex items-center gap-2")
                    LogSlider(
                        v-model="form.icon_size"
                        :min="0.2"
                        :max="2.5"
                        log
                        suffix="x"
                        class="flex-1"
                    )
                    ColorSwatch(v-model="form.icon_color" clearable)

        //- Duplicate size slider + color swatch, also shown in the sidebar row so they're
        //- adjustable without opening the dialog
        LogSlider(
            v-if="form.icon_id"
            v-model="form.icon_size"
            :min="0.2"
            :max="2.5"
            log
            suffix="x"
            class="flex-1"
        )
        ColorSwatch(v-if="form.icon_id" v-model="form.icon_color" clearable)

        //- Clear button (only visible when an icon is selected)
        UButton(
            v-if="form.icon_id"
            type="button"
            color="neutral"
            variant="ghost"
            size="md"
            icon="material-symbols:close"
            :aria-label="t('background.remove_icon_aria')"
            @click="form.icon_id = null"
        )

//- Icon position — the same top/middle/bottom boxes as the text, plus the offset corner
ToggleGroup(
    v-if="form.icon_id"
    v-model="form.icon_position"
    :items="icon_position_items"
    :label="t('font_style.position_label')"
)

//- Icon style: on a disc of colour, and in three hues derived from its colour rather than tones
div(v-if="form.icon_id" class="flex flex-wrap gap-x-4 gap-y-1")
    UCheckbox(v-model="form.icon_medallion" :label="t('background.icon_background_checkbox')")
    UCheckbox(v-model="form.icon_hues" :label="t('background.icon_multicolor_checkbox')")


//- One-time low-resolution warning shown right after a new image is added
UModal(v-model:open="low_res_dialog_open" :ui="{content: 'max-w-sm'}")
    template(#header)
        p(class="text-lg font-semibold") {{ bg_dpi_warning?.title }}
    template(#body)
        div(class="flex flex-col gap-3")
            p(class="text-sm text-muted") {{ bg_dpi_warning?.body }}
            dl(class="text-xs text-muted flex flex-col gap-0.5")
                div(class="flex justify-between gap-2")
                    dt {{ t('background.dpi_modal_image_size') }}
                    dd {{ bg_dpi_warning?.actual_size }}
                div(v-if="bg_dpi_warning?.acceptable_size" class="flex justify-between gap-2")
                    dt {{ t('background.dpi_modal_acceptable_size') }}
                    dd {{ bg_dpi_warning?.acceptable_size }}
                div(class="flex justify-between gap-2")
                    dt {{ t('background.dpi_modal_recommended_size') }}
                    dd {{ bg_dpi_warning?.recommended_size }}
    template(#footer)
        div(class="flex justify-end w-full")
            UButton(type="button" color="neutral" variant="subtle" size="sm" @click="low_res_dialog_open = false") {{ t('background.understood_button') }}

</template>

<script setup lang="ts">
// Background section — image, pattern, and icon pickers, plus color and mode controls

import {inject, ref, computed, watch, onMounted, onUnmounted} from 'vue'
import {useDark} from '@vueuse/core'
import {useI18n} from 'vue-i18n'
import {FORM_KEY, IS_MOBILE_KEY} from '../../form_state'
import type {FormState} from '../../form_state'
import {suggested_icons, icon_categories, preset_icon_svgs, is_preset_icon,
    load_preset_icon_svgs} from '../../services/icons'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import {PATTERNS, PREVIEW_PATTERNS, get_preview_url, get_preview_size,
    load_pattern_svgs, BORDER_TILES, find_border_tile, get_border_preview_style} from '../../services/patterns'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import {BACKGROUNDS, PREVIEW_BGS, bg_thumb_url, fetch_bg_preview, adopt_bg_image,
    bg_image_is_user_upload, bg_image_is_illustration, adopted_bg_suggestion_id, get_large_copy,
    read_render_image} from '../../services/backgrounds'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import {bg_suggestions, pending_suggestion_id, failed_suggestion_id,
    select_bg_suggestion, bg_collection, failed_collection_key} from '../../embed'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import {VECTOR_BACKGROUNDS, find_vector_background, get_preview_url as get_vector_preview_url} from '../../services/vector_backgrounds'
import {gradient_allowed} from 'bookcover-web'
import {check_bg_image_dpi} from '../../dpi'
import type {BgImageDpiWarning} from '../../dpi'
import {synthesize_fill, all_image_regions, VECTOR_BG_AUTO_COLOR, find_builtin_icon,
    get_builtin_bg} from 'bookcover-web'
import {image_regions} from '../../image_regions_cache'
import {contrast_color, visible_fill} from '../../svg_utils'
import {clipboard_read_possible} from '../../clipboard'
import ColorPicker from './ColorPicker.vue'
import ColorSwatch from './ColorSwatch.vue'
import LogSlider from '../LogSlider.vue'
import ToggleGroup from '../ToggleGroup.vue'
import type {ToggleItem} from '../ToggleGroup.vue'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import SidebarPickerDialog from './SidebarPickerDialog.vue'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import CoverageButtons from './CoverageButtons.vue'
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
import CollectionChooser from './CollectionChooser.vue'

// Inject the shared form state
const form = inject(FORM_KEY)!
const is_mobile = inject(IS_MOBILE_KEY)!
const is_dark = useDark()
const {t} = useI18n()

// Iconify's icon browser, linked from the icon picker's help. Bound from here rather than
// written in the template, where the `//` in a quoted Pug attribute derails vue-tsc's parse of
// everything after it
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const ICONIFY_SITE = 'https://icon-sets.iconify.design'

// Kick off the preset icon SVG payload load as soon as this section mounts, so the trigger
// preview and picker grid resolve locally rather than hitting the Iconify API — see
// services/icons.ts. Safe to call from multiple component instances; the import is shared
load_preset_icon_svgs()

// Resolve an icon id to a displayable image URL. A "builtin:<id>" id renders from an inline
// data URI (bundled into the app, see bookcover-core's builtin_icons.ts); a curated preset id
// (see preset_icons.ts) renders from the bundled preset SVG payload, blank until it's loaded;
// anything else (a custom Iconify id the user typed) fetches from the Iconify API directly
function icon_url(id:string): string {
    const [collection, name] = id.split(':')
    if (collection === 'builtin') {
        const svg = find_builtin_icon(name)
        return svg ? `data:image/svg+xml,${encodeURIComponent(svg)}` : ''
    }
    if (is_preset_icon(id)) {
        const preset_svg = preset_icon_svgs.value[id]
        return preset_svg ? `data:image/svg+xml,${encodeURIComponent(preset_svg)}` : ''
    }
    return `https://api.iconify.design/${collection}/${name}.svg`
}

/** Build {id, url} icon swatches for a list of icon ids */
function to_icon_swatches(ids:string[]): {id:string, url:string}[] {
    return ids.map(id => ({id, url: icon_url(id)}))
}

// Suggested icons grouped by theme, for the picker dialog's subheadings — computed so the
// swatches switch from the Iconify network fallback to the bundled data URI once
// preset_icon_svgs finishes loading
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const ICON_GROUPS = computed(() => icon_categories.map(c => ({id: c.id, icons: to_icon_swatches(c.icons)})))

// First 4 icons used as preview thumbnails in the trigger area
const PREVIEW_ICONS = computed(() => to_icon_swatches(suggested_icons.slice(0, 4)))

// Controls each picker dialog's open state
const icon_picker_open = ref(false)
const bg_picker_open = ref(false)
const pattern_picker_open = ref(false)

// The background picker's tab, kept between openings
type BgTab = 'photos' | 'illustrations' | 'collection'
const bg_tab = ref<BgTab>('photos')
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const bg_tabs = computed(() => [
    {label: t('background.photos_label'), value: 'photos'},
    {label: t('background.designs_label'), value: 'illustrations'},
    {label: t('background.bible_label'), value: 'collection'},
])

// The first opening starts where the current background came from: an illustration, else the
// Bible collection when the host says the cover uses one of its images, else photos
let bg_tab_chosen = false
watch(bg_picker_open, open => {
    if (!open || bg_tab_chosen)
        return
    bg_tab_chosen = true
    if (form.bg_vector_id)
        bg_tab.value = 'illustrations'
    else if (bg_collection.value?.current && form.bg_image)
        bg_tab.value = 'collection'
})

// The collection's chooser loads once its tab is first shown, and then stays loaded
const collection_visited = ref(false)
watch(() => bg_picker_open.value && bg_tab.value === 'collection', showing => {
    if (showing)
        collection_visited.value = true
}, {immediate: true})

// Whether a photo background is set — an upload or a built-in
const has_bg_image = computed(() => !!form.bg_image || !!form.bg_image_builtin)
// The generator draws no gradient behind a painted or torn picture (see gradient_allowed)
const gradient_allowed_here = computed(() =>
    gradient_allowed(form.bg_image_coverage, has_bg_image.value))

// Object URL for an uploaded bg_image File — revokes previous URL on change
const upload_url = computed(() => form.bg_image ? URL.createObjectURL(form.bg_image) : '')
watch(upload_url, (_new, old) => { if (old) URL.revokeObjectURL(old) })

// Small preview of the current photo background: the upload itself, or a built-in's thumbnail
const bg_image_url = computed(() => (
    form.bg_image_builtin ? bg_thumb_url(form.bg_image_builtin) : upload_url.value
))

// bg_color's resolved value when left auto (null) — complements the background image, a fixed
// neutral tan for a vector background (no pixels to sample), or white when there's neither.
// Mirrors the same fallback resolve_colors() applies at generate time (see design.ts), so this
// picker's swatch/preview always match what actually renders
const effective_bg_color = computed(() => {
    if (form.bg_color) return form.bg_color
    const regions = image_regions.value
    if (!regions) return form.bg_vector_id ? VECTOR_BG_AUTO_COLOR : '#ffffff'
    return synthesize_fill(all_image_regions(regions))
})

// White or black text, whichever contrasts more against effective_bg_color — used for the
// "auto" label overlaid on the bg color preview swatch
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const bg_color_preview_contrast = computed(() => contrast_color(effective_bg_color.value))

// Fill color for pattern preview swatches — the chosen pattern color if set, otherwise
// whichever of black/white contrasts against the actual background color behind it, so the
// preview matches how the pattern actually renders on the cover
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const pattern_preview_fill = computed(() => form.pattern_color ?? contrast_color(effective_bg_color.value))

// Fill for the picker's thumbnails (and the placeholder strip): the preview fill, swapped for
// black/white when it's too close to the background to show each option's shape
const pattern_thumb_fill = computed(() => visible_fill(pattern_preview_fill.value, effective_bg_color.value))

// The border picked through the pattern picker, if any — shown on the trigger, and disables the
// pattern scale (borders have no size option)
const selected_border = computed(() => find_border_tile(form.pattern_id))

// Currently selected vector background, if any — used for the trigger preview thumbnail
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const selected_vector_bg = computed(() => (
    form.bg_vector_id ? find_vector_background(form.bg_vector_id) : undefined
))

// Whether the trigger is showing an active image/vector preview — shrinks the suggested
// examples so they fit alongside it instead of replacing them
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const has_active_bg = computed(() => !!bg_image_url.value || !!selected_vector_bg.value)

// Intrinsic pixel dimensions of the current image — a built-in's original's (baked, so nothing
// is downloaded), or an upload's, decoded async whenever the file changes. For one whose File is a
// smaller copy it's the largest copy's, which is what prints
const bg_image_px = ref<{width:number, height:number} | null>(null)

// Live resolution warning for the current image against the current print size (full-cover
// basis) — null when resolution is fine or nothing is uploaded yet
const bg_dpi_warning = computed<BgImageDpiWarning | null>(() => {
    if (!bg_image_px.value)
        return null
    try {
        return check_bg_image_dpi(form, bg_image_px.value.width, bg_image_px.value.height,
            bg_image_is_illustration.value)
    } catch {
        return null
    }
})

// Short clickable label for the inline warning — full detail lives in the dialog it opens
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const dpi_warning_short = computed(() => (
    bg_dpi_warning.value?.level === 'very_low' ? t('background.dpi_short_very_low') : t('background.dpi_short_low')
))

// Inline warning styling — amber for the mild tier, red for the severe tier
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const dpi_warning_class = computed(() => ({
    'text-amber-600 dark:text-amber-400': bg_dpi_warning.value?.level === 'low',
    'text-red-600 dark:text-red-400': bg_dpi_warning.value?.level === 'very_low',
}))
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const dpi_warning_icon = computed(() => (
    bg_dpi_warning.value?.level === 'very_low' ? 'material-symbols:error' : 'material-symbols:warning'
))

// One-time low-resolution dialog, opened when a newly user-added image is below print quality
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const low_res_dialog_open = ref(false)

// Suggestion ids whose thumbnail url failed to load — the host's urls are opaque to us and can
// go stale, so those tiles render their label instead of an empty box
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const broken_suggestions = ref(new Set<string>())

/** Border + cursor classes for a suggestion tile, by its selected/pending/failed state */
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function suggestion_tile_class(id:string): string[] {
    return [
        border_class(id),
        pending_suggestion_id.value === id ? 'cursor-wait' : 'cursor-pointer hover:scale-[1.05]',
    ]
}

/** Which border a suggestion tile gets — selected wins over failed */
function border_class(id:string): string {
    if (adopted_bg_suggestion_id.value === id)
        return 'border-(--ui-text)'
    if (failed_suggestion_id.value === id)
        return 'border-red-600 dark:border-red-400'
    return 'border-transparent'
}

// A failed selection shouldn't leave its error sitting there next time the picker is opened
watch(bg_picker_open, (open) => {
    if (open) {
        failed_suggestion_id.value = null
        failed_collection_key.value = null
    }
})

/** Decode a File's intrinsic pixel dimensions */
async function decode_image_size(file:File):Promise<{width:number, height:number}> {
    const bitmap = await createImageBitmap(file)
    const size = {width: bitmap.width, height: bitmap.height}
    bitmap.close()
    return size
}

// Re-read pixel dimensions whenever the image changes, then show the one-time low-res dialog if
// a newly user-added image doesn't meet the current print size. adopt_bg_image sets the flag
// for images the user chose themselves (upload, paste, host suggestion, Bible image) — not for
// built-in backgrounds, which are known good. Only an image added from the sidebar (an upload or
// paste) gets the dialog: one picked in the picker is one of many being tried, so the picker's
// footer warns instead, without interrupting
watch(() => [form.bg_image, form.bg_image_builtin] as const, async ([file, builtin]) => {
    const check_dialog = bg_image_is_user_upload.value
    bg_image_is_user_upload.value = false
    if (builtin) {
        const info = get_builtin_bg(builtin)
        bg_image_px.value = info ? {width: info.width, height: info.height} : null
        return
    }
    if (!file) {
        bg_image_px.value = null
        return
    }
    let size:{width:number, height:number}
    try {
        size = await decode_image_size(file)
    } catch (error) {
        // A file the user just added that this browser can't decode (corrupt, or a format it
        // lacks, e.g. HEIC/AVIF on some devices) can never render — turn it away with a message
        // rather than keep an image every preview would fail on. Anything else is still a bug
        if (!check_dialog || !(error instanceof DOMException && error.name === 'InvalidStateError'))
            throw error
        if (form.bg_image === file) {
            adopt_bg_image(form, null)
            bg_image_error.value = t('background.suggestion_failed')
        }
        return
    }
    // Bail if the image changed again while decoding
    if (form.bg_image !== file)
        return
    const longest_side = get_large_copy(file)?.longest_side
    if (longest_side) {
        const scale = longest_side / Math.max(size.width, size.height)
        size = {width: Math.round(size.width * scale), height: Math.round(size.height * scale)}
    }
    bg_image_px.value = size
    if (!check_dialog || bg_picker_open.value)
        return
    try {
        if (check_bg_image_dpi(form, size.width, size.height, bg_image_is_illustration.value))
            low_res_dialog_open.value = true
    } catch { /* print dimensions not resolvable yet */ }
})

// The image whose largest copy has been measured, or is being
let measured_large:File | null = null

// When a smaller copy falls short and its largest copy's size isn't known, measure that before
// letting the warning stand
watch(bg_dpi_warning, async warning => {
    const file = form.bg_image
    const large = file ? get_large_copy(file) : null
    if (!warning || !file || !large || large.longest_side || measured_large === file)
        return
    measured_large = file
    try {
        const image = await read_render_image(form, 'final')
        const size = image ? await decode_image_size(image) : null
        if (size && form.bg_image === file)
            bg_image_px.value = size
    } catch (error) {
        // The smaller copy's size stands
        console.warn(error)
    }
})

/** Apply a built-in background by its filename — no download: the preview fetches its own
 *  preview-sized copy, and only a final export ever needs the original */
function select_suggested_bg(filename:string): void {
    adopt_bg_image(form, {builtin: filename})
}

// How long the pointer has to rest on a tile before its preview copy is prefetched — long enough
// that sweeping across the grid on the way somewhere else fetches nothing
const PREFETCH_DELAY_MS = 150
let prefetch_timer:ReturnType<typeof setTimeout> | null = null

/** Start fetching a built-in's preview copy once the pointer rests on its tile, so the click that
 *  usually follows renders without waiting on the network */
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function prefetch_bg(filename:string): void {
    cancel_prefetch_bg()
    prefetch_timer = setTimeout(() => {
        prefetch_timer = null
        fetch_bg_preview(filename).catch(() => { /* the render retries and reports it */ })
    }, PREFETCH_DELAY_MS)
}

/** Drop a pending prefetch when the pointer leaves its tile before the delay is up */
function cancel_prefetch_bg(): void {
    if (prefetch_timer === null)
        return
    clearTimeout(prefetch_timer)
    prefetch_timer = null
}

/** Select a built-in vector background — mutually exclusive with a photo image */
function select_vector_bg(id:string): void {
    adopt_bg_image(form, null)
    form.bg_vector_id = id
    // Vector backgrounds are always rendered full-wrap (generator forces it, position UI is hidden)
    form.bg_image_coverage = 'full'
}

/** Clear whichever background (photo or vector design) is currently active */
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function clear_background(): void {
    adopt_bg_image(form, null)
}

/** Look up a pattern by the form's pattern_id — returns undefined when none selected */
function get_selected_pattern() {
    return form.pattern_id ? PATTERNS.find(p => p.id === form.pattern_id) : undefined
}

/** Select a pattern or frame, or remove it when it's already the selected one */
function select_pattern(id:string): void {
    form.pattern_id = form.pattern_id === id ? null : id
}

// URL for the selected icon — used in the trigger area preview
const selected_icon_url = computed(() => form.icon_id ? icon_url(form.icon_id) : '')

// Load status of the trigger-area preview thumbnail itself, driven by the img's own
// load/error events rather than a throwaway probe — covers icons already saved on mount too
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const icon_preview_status = ref<'valid' | 'invalid' | null>(null)
watch(selected_icon_url, () => { icon_preview_status.value = null })

/** Select an icon from the suggested grid, or remove it when it's already the selected one */
function select_icon(id:string): void {
    // Clicking the selected icon again removes it, as clearing the custom id field does
    if (form.icon_id === id) {
        form.icon_id = null
        icon_id_status.value = null
        return
    }
    form.icon_id = id
    icon_id_status.value = 'valid'
}

// Existence-check state for the custom Iconify id field: null = not checked/empty
const icon_id_status = ref<'checking' | 'valid' | 'invalid' | null>(null)
let icon_id_check_timer: ReturnType<typeof setTimeout> | null = null

// Status icon/color for the custom Iconify id field — mirrors FontUploadModal's status display
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const icon_id_status_icon = computed(() => ({
    checking: 'material-symbols:progress-activity',
    valid: 'material-symbols:check-circle',
    invalid: 'material-symbols:error',
}[icon_id_status.value ?? 'checking']))
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const icon_id_status_class = computed(() => ({
    'text-muted': icon_id_status.value === 'checking',
    'text-green-600 dark:text-green-400': icon_id_status.value === 'valid',
    'text-red-600 dark:text-red-400': icon_id_status.value === 'invalid',
}))

/** Check whether a given id resolves to a real icon — a bundled builtin or curated preset id
 *  checks locally, any other Iconify id via image load/error */
function check_icon_id(id:string): void {
    const [collection, name] = id.split(':')
    if (collection === 'builtin') {
        icon_id_status.value = find_builtin_icon(name) ? 'valid' : 'invalid'
        return
    }
    if (is_preset_icon(id)) {
        icon_id_status.value = 'valid'
        return
    }
    const img = new Image()
    img.onload = () => { if (form.icon_id === id) icon_id_status.value = 'valid' }
    img.onerror = () => { if (form.icon_id === id) icon_id_status.value = 'invalid' }
    img.src = `https://api.iconify.design/${collection}/${name}.svg`
}

/** Sync the custom Iconify id input to form, debounced existence check */
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
function on_custom_icon_input(e:Event): void {
    const val = (e.target as HTMLInputElement).value
    form.icon_id = val || null
    if (icon_id_check_timer !== null) clearTimeout(icon_id_check_timer)
    if (!val) {
        icon_id_status.value = null
        return
    }
    if (!val.includes(':')) {
        icon_id_status.value = 'invalid'
        return
    }
    icon_id_status.value = 'checking'
    icon_id_check_timer = setTimeout(() => check_icon_id(val), 300)
}

// Icon position options, sharing the text fields' top/middle/bottom labels
// @ts-ignore TS6133 — used in Pug template; Volar can't trace Pug bindings
const icon_position_items = computed<ToggleItem<FormState['icon_position']>[]>(() => [
    {label: t('font_style.position_top'), value: 'top'},
    {label: t('font_style.position_middle'), value: 'middle'},
    {label: t('font_style.position_bottom'), value: 'bottom'},
    {label: t('background.icon_position_offset'), value: 'offset'},
])

// Preset primary swatches, weighted light since most covers here are upbeat Christian books.
// Columns pair by hue: neutral, warm neutral, red, orange, green, teal, blue, purple.
// Row 0 = light tints; row 1 = muted mid-tones, except near-black and navy (the classic Bible
// colors). All muted enough to stay within CMYK gamut. `value` is what the cover gets;
// `display` is what the swatch paints — the light tints are near-invisible against the UI at
// their true value, so they show a darker, more saturated variant of the same hue (~9% less
// lightness) and the bg color preview beside them shows the true color once picked
const primary_swatch_rows:{value:string, display:string}[][] = [
    [
        {value: '#ffffff', display: '#ebe9e6'},
        {value: '#f4eedf', display: '#eaddbb'},
        {value: '#f3d9d3', display: '#ecb8ac'},
        {value: '#f6dcc0', display: '#f5c693'},
        {value: '#dbe6d0', display: '#c4d8b0'},
        {value: '#d3e6e3', display: '#b4d7d1'},
        {value: '#d8e2f0', display: '#b5c9e5'},
        {value: '#e3dbee', display: '#cabae1'},
    ],
    ['#22252a', '#b08860', '#c47f73', '#d4a052', '#86a07c', '#5c9592', '#1f2f50', '#8e7aa6']
        .map(value => ({value, display: value})),
]

// Debounce timer for bg_color input — emit only after 2s of no changes
let bg_color_timer: ReturnType<typeof setTimeout> | null = null

/** Debounce bg_color input: update form only after 2s of no changes */
function on_bg_color_input(e:Event): void {
    const value = (e.target as HTMLInputElement).value
    if (bg_color_timer !== null) clearTimeout(bg_color_timer)
    bg_color_timer = setTimeout(() => { form.bg_color = value }, 2000)
}


/** Read the selected file from the file input and store it on the form */
function on_image_change(event:Event): void {
    const file = (event.target as HTMLInputElement).files?.[0]
    adopt_bg_image(form, file ? {file} : null, {user_upload: true})
}

/** Extract an image file from a DataTransferItemList, if present */
function image_from_clipboard(items:DataTransferItemList): File | null {
    for (const item of items) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
            return item.getAsFile()
        }
    }
    return null
}

// Both Paste buttons are left out where the browser would refuse every click without asking the
// user (Ctrl+V still works there). A page's policy can't change once loaded, so it's read once
// @ts-ignore TS6133 — used in Pug template
const can_paste = clipboard_read_possible()

// Why the last Paste button click found nothing to paste, shown beside both Paste buttons
const paste_error = ref<string | null>(null)

// Why the last image the user added was turned away (this browser couldn't decode it)
const bg_image_error = ref<string | null>(null)

// Any new background (from either Paste, Ctrl+V, an upload or the picker) clears the messages —
// the undecodable-image one only once something replaces it, as rejecting the image empties the slot
watch(() => [form.bg_image, form.bg_image_builtin, form.bg_vector_id], () => {
    paste_error.value = null
    if (form.bg_image || form.bg_image_builtin || form.bg_vector_id)
        bg_image_error.value = null
})

/** Paste button: read image from clipboard API. The read is refused when the user (or the
 *  browser, or an embedding host's iframe permissions) denies clipboard access, and isn't
 *  there at all in some browsers — an expected outcome, so it's explained rather than reported,
 *  pointing to Ctrl+V (on_global_paste below), which needs no permission */
// @ts-ignore TS6133 — used in Pug template
async function on_paste_click(): Promise<void> {
    paste_error.value = null
    let items:ClipboardItems
    try {
        items = await navigator.clipboard.read()
    } catch {
        paste_error.value = t('background.paste_unavailable')
        return
    }
    for (const item of items) {
        const image_type = item.types.find(t => t.startsWith('image/'))
        if (image_type) {
            const blob = await item.getType(image_type)
            adopt_bg_image(form, {file: new File([blob], 'pasted', {type: image_type})},
                {user_upload: true})
            return
        }
    }
    paste_error.value = t('background.paste_no_image')
}

/** Global Ctrl+V handler — only applies when no image is set and no text input is focused */
function on_global_paste(event:ClipboardEvent): void {
    const active = document.activeElement
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return
    if (!event.clipboardData) return
    const file = image_from_clipboard(event.clipboardData.items)
    if (file) {
        event.preventDefault()
        adopt_bg_image(form, {file}, {user_upload: true})
    }
}

onMounted(() => window.addEventListener('paste', on_global_paste))
onUnmounted(() => {
    window.removeEventListener('paste', on_global_paste)
    cancel_prefetch_bg()
})

// Pull in the pattern SVG payload once the sidebar is up. Deliberately not awaited — it's a
// separate chunk kept off the initial bundle, and the swatches fill in when it lands
onMounted(() => void load_pattern_svgs())
</script>
